'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Icon } from '../../../prototype/components/Icon/Icon';
import { backendGet, backendPost } from '../../../prototype/lib/backendClient';
import {
  readCart,
  readBackendUser,
  removeFromCart,
  subscribeCart,
} from '../../../prototype/lib/cartStorage';
import {
  TABBY_CANCEL_MESSAGE,
  TABBY_FAILURE_MESSAGE,
} from '../../../prototype/lib/tabby';
import { AnalyticsEvent, identifyUser, initAnalytics, track } from '../../../lib/analytics';
import { readPaymentId } from './paymentId';

/** ما يعيده `GET /payments/mine/:id` — حالة صفٍّ واحد لا صفّ الدفعة كاملاً. */
type MyPaymentStatus = { id: string; status: string; courseId?: string | null };

/** كم ننتظر تأكيد البوابة قبل أن نطلب من العميل التحقق لاحقاً. */
const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 90_000;
/** كل كم محاولة تُطلب المزامنة من البوابة بدل القراءة من قاعدتنا. */
const GATEWAY_SYNC_EVERY = 3;

/**
 * البوابة تعيد العميل إلى هنا بـ`paymentId` فقط — الحالة تصل عبر webhook
 * بعدها بلحظات. بلا استطلاع كانت الصفحة تعلن «بانتظار التأكيد» إلى الأبد
 * حتى بعد نجاح الدفع فعلاً، فيظن العميل أن عمليته فشلت.
 *
 * والاستطلاع على `/payments/mine/:id` لا على القائمة: كان يجلب **تاريخ
 * المستخدم كلّه** كل ثلاث ثوانٍ ليقرأ منه صفّاً واحداً.
 *
 * كل نتيجة تُوسَم بمفتاح طلبها (`paymentId` + رقم المحاولة)، وما لا يطابق
 * الطلب الحالي يُعامَل كأنه لم يصل. بذلك تبدأ «إعادة المحاولة» من الانتظار بلا
 * تصفير متزامن للحالة داخل التأثير — ذاك يُطلق عرضاً متتالياً
 * (`react-hooks/set-state-in-effect`).
 */
function usePaymentStatus(paymentId: string | null) {
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${paymentId ?? ''}#${attempt}`;
  const [result, setResult] = useState<{
    key: string;
    status: string;
    courseId: string | null;
  } | null>(null);

  useEffect(() => {
    const safePaymentId = readPaymentId(paymentId);
    if (!safePaymentId) return;
    const encodedPaymentId = encodeURIComponent(safePaymentId);

    let cancelled = false;
    const startedAt = Date.now();
    let polls = 0;

    /*
     * لا نعتمد على رابط العودة ولا ننتظر الـwebhook وحده — لأي بوابة. حين
     * انقطع webhook StreamPay (2026-10-20) دفع المشترون وبقيت الصفحة «بانتظار
     * التأكيد» ثم «تعذّر». المزامنة تسأل البوابة عبر الخادم أول مرّة ثم كل
     * بضع محاولات، والقراءات بينها من قاعدتنا.
     */
    async function check() {
      try {
        const sync = polls % GATEWAY_SYNC_EVERY === 0;
        polls += 1;
        const found = sync
          ? await backendPost<MyPaymentStatus>(`/payments/mine/${encodedPaymentId}/sync`, {})
          : await backendGet<MyPaymentStatus>(
          `/payments/mine/${encodedPaymentId}`,
        );
        if (!cancelled) {
          setResult({
            key: requestKey,
            status: found.status.toLowerCase(),
            courseId: found.courseId ?? null,
          });
          return found.status === 'PAID' || found.status === 'FAILED' || found.status === 'REFUNDED';
        }
      } catch {
        // جلسة منتهية أو شبكة أو ٤٠٤ — نُبقي حالة الانتظار ونعيد المحاولة،
        // و`POLL_TIMEOUT_MS` أدناه يمنع أن يصير الاستطلاع أبدياً.
      }
      return false;
    }

    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const settled = await check();
      if (cancelled || settled) return;
      if (Date.now() - startedAt >= POLL_TIMEOUT_MS) {
        setResult((previous) => ({
          key: requestKey,
          status: 'timeout',
          courseId: previous?.key === requestKey ? previous.courseId : null,
        }));
        return;
      }
      timer = setTimeout(() => void tick(), POLL_INTERVAL_MS);
    };
    void tick();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [paymentId, requestKey]);

  const current = result?.key === requestKey ? result : null;
  return {
    status: paymentId ? (current?.status ?? null) : 'unavailable',
    courseId: current?.courseId ?? null,
    retry: () => setAttempt((value) => value + 1),
  };
}

/**
 * حدث الشراء يُسجَّل هنا لا عند الضغط على «ادفع»: هذه أول لحظة نعرف فيها أن
 * البوابة سوّت الدفعة فعلاً. القمع يحسب متعلّمين فريدين، لا عدد الأحداث.
 */
function usePurchaseTracking(paid: boolean, paymentId: string | null, courseId: string | null): void {
  const reported = useRef<string | null>(null);

  useEffect(() => {
    if (!paid || !paymentId || reported.current === paymentId) return;
    reported.current = paymentId;
    initAnalytics();
    const user = readBackendUser();
    if (user) identifyUser(user);
    track(AnalyticsEvent.PURCHASE, { paymentId, ...(courseId ? { courseId } : {}) });
  }, [paid, paymentId, courseId]);
}

/**
 * السلّة تُفرَّغ هنا بعد تأكيد الخادم — لا عند التحويل لتابي: من يلغي
 * يعود إلى سلّته كما تركها (قائمة تابي).
 */
function useClearPurchasedFromCart(paid: boolean, courseId: string | null): void {
  useEffect(() => {
    if (paid && courseId) removeFromCart(courseId);
  }, [paid, courseId]);
}

/** هل ما زال المعسكر في السلّة؟ — لوجهة «أعد المحاولة» بعد إلغاء تابي. */
function useInCart(courseId: string | null): boolean {
  return useSyncExternalStore(
    subscribeCart,
    () => Boolean(courseId) && readCart().some((item) => item.id === courseId),
    () => false,
  );
}

export function PaymentCallbackClient() {
  const params = useSearchParams();
  const paymentId = readPaymentId(params.get('paymentId'));
  const isTabby = params.get('gateway') === 'tabby';
  const outcome = params.get('outcome');
  const { status, courseId, retry } = usePaymentStatus(paymentId);
  const paid = status === 'paid';
  usePurchaseTracking(paid, paymentId, courseId);
  useClearPurchasedFromCart(paid, courseId);
  /*
   * عودة تابي بإلغاء أو رفض تُعرض رسالتها فوراً ولا ينتظر العميل ٩٠ ثانية:
   * تابي تقلب الدفعة `EXPIRED` بعد دقائق من الإلغاء لا في لحظته. العرض وحده
   * يتبع الرابط — المال والوصول يتبعان الخادم، والاستطلاع مستمرّ: لو تأكّد
   * دفعٌ فعلاً تنقلب الصفحة إلى «تم تأكيد الدفع».
   */
  const tabbyNotCompleted =
    Boolean(paymentId) &&
    isTabby &&
    (outcome === 'cancel' || outcome === 'failure') &&
    status !== 'paid' &&
    status !== 'refunded';
  const failed = status === 'failed' || tabbyNotCompleted;
  const refunded = status === 'refunded';
  /*
   * بعد إلغاء/رفض تابي الخطوة التالية هي إعادة المحاولة (قائمة تابي): العودة
   * إلى السلّة إن كان المعسكر فيها، وإلا إلى المعسكرات.
   */
  const inCart = useInCart(courseId);
  const retryLink =
    isTabby && failed
      ? inCart
        ? { href: '/cart', label: 'العودة إلى السلة' }
        : { href: '/bootcamps', label: 'العودة إلى المعسكرات' }
      : null;
  const delayed = status === 'timeout' || status === 'unavailable';
  // رسائل تابي المعتمدة بعد العودة: الإلغاء غير الرفض.
  const failedMessage = isTabby
    ? outcome === 'cancel'
      ? TABBY_CANCEL_MESSAGE
      : TABBY_FAILURE_MESSAGE
    : 'لم تكتمل عملية الدفع. راجع سجل مدفوعاتك قبل إعادة المحاولة إذا ظهر خصم في حسابك.';

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        background: 'var(--bg-section-gray)',
        padding: '1.5rem',
      }}
    >
      <section
        style={{
          width: 'min(100%, 520px)',
          background: 'var(--bg-card)',
          border: '1px solid var(--border-default)',
          borderRadius: 'var(--radius-card)',
          boxShadow: 'var(--shadow-card)',
          padding: '2rem',
          textAlign: 'center',
        }}
      >
        <span
          style={{
            width: 56,
            height: 56,
            display: 'inline-grid',
            placeItems: 'center',
            borderRadius: '50%',
            background: paid ? 'var(--bg-tag-green)' : failed ? 'var(--bg-tag-red)' : 'var(--bg-section-gray)',
            color: paid ? 'var(--color-success)' : failed ? 'var(--color-error)' : 'var(--text-muted)',
            marginBottom: 16,
          }}
        >
          <Icon name={paid ? 'check-circle' : failed ? 'x-circle' : 'clock'} size={28} />
        </span>
        <h1 aria-live="polite" style={{ margin: 0, fontSize: 'var(--fs-h2)' }}>
          {paid ? 'تم تأكيد الدفع' : failed ? (isTabby && outcome === 'cancel' ? 'أُلغيت الدفعة' : 'تعذر الدفع') : refunded ? 'تم استرداد العملية' : delayed ? 'تعذّر تأكيد حالة الدفع الآن' : 'بانتظار تأكيد الدفع'}
        </h1>
        <p style={{ color: 'var(--text-muted)', lineHeight: 1.8 }}>
          {paid
            ? 'تم تأكيد عمليتك. افتح معسكراتك للاطلاع على وصولك وخطوتك التالية.'
            : failed
              ? failedMessage
              : refunded ? 'سُجّلت العملية كمستردة. يمكنك مراجعة تفاصيلها في سجل مدفوعاتك.' : delayed ? 'راجع سجل مدفوعاتك أو أعد التحقق. تأخر التأكيد لا يعني فشل العملية؛ لا تكرر الدفع قبل التحقق.' : 'نتحقق من البوابة الآن — تُحدَّث الصفحة تلقائياً خلال ثوانٍ.'}
        </p>
        {delayed && paymentId && <button type="button" className="etra-btn etra-btn--secondary" onClick={retry}>إعادة التحقق</button>}
        {paymentId && (
          <p style={{ color: 'var(--text-muted)', fontSize: 'var(--fs-xs)' }}>
            رقم العملية: {paymentId}
          </p>
        )}
        {/*
          الوجهة تتبع النتيجة.

          كان الزرّ الثانوي يشير إلى `/pricing` — مسارٌ متقادم يُحيل إلى المتجر،
          ولا صلة له بمن أنهى شراءه للتوّ. والأهمّ أن الزرّ الأول كان يذهب إلى
          لوحة الطالب العامة لا إلى **ما اشتراه**: المشتري يصل الصفحة التي تعلن
          نجاح دفعه ثم لا يجد طريقاً إلى معسكره.
        */}
        <div style={{ display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap', marginTop: 20 }}>
          <Link
            href={retryLink?.href ?? (paid ? (courseId ? `/student/bootcamps/${encodeURIComponent(courseId)}` : '/student/bootcamps') : '/student/invoices')}
            style={{
              padding: '10px 16px',
              borderRadius: 'var(--radius-button)',
              background: 'var(--color-primary)',
              color: 'var(--text-on-primary)',
              fontWeight: 'var(--fw-bold)',
            }}
          >
            {retryLink?.label ?? (paid ? (courseId ? 'افتح معسكرك' : 'افتح معسكراتي') : 'سجل مدفوعاتي')}
          </Link>
          <Link
            href="/student"
            style={{
              padding: '10px 16px',
              borderRadius: 'var(--radius-button)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-primary)',
              fontWeight: 'var(--fw-bold)',
            }}
          >
            لوحة الطالب
          </Link>
        </div>
      </section>
    </main>
  );
}
