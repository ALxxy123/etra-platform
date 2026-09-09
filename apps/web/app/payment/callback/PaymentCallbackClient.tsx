'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../../prototype/components/Icon/Icon';
import { backendGet } from '../../../prototype/lib/backendClient';
import { AnalyticsEvent, track } from '../../../lib/analytics';

/** ما يعيده `GET /payments/mine/:id` — حالة صفٍّ واحد لا صفّ الدفعة كاملاً. */
type MyPaymentStatus = { id: string; status: string };

/** كم ننتظر تأكيد البوابة قبل أن نطلب من العميل التحقق لاحقاً. */
const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 90_000;

/**
 * البوابة تعيد العميل إلى هنا بـ`paymentId` فقط — الحالة تصل عبر webhook
 * بعدها بلحظات. بلا استطلاع كانت الصفحة تعلن «بانتظار التأكيد» إلى الأبد
 * حتى بعد نجاح الدفع فعلاً، فيظن العميل أن عمليته فشلت.
 *
 * والاستطلاع على `/payments/mine/:id` لا على القائمة: كان يجلب **تاريخ
 * المستخدم كلّه** كل ثلاث ثوانٍ ليقرأ منه صفّاً واحداً.
 */
function usePaymentStatus(paymentId: string | null, initial: string | null) {
  const [status, setStatus] = useState<string | null>(initial);

  useEffect(() => {
    if (!paymentId || initial === 'paid' || initial === 'failed') return;

    let cancelled = false;
    const startedAt = Date.now();

    async function check() {
      try {
        const found = await backendGet<MyPaymentStatus>(
          `/payments/mine/${paymentId}`,
        );
        if (!cancelled) {
          setStatus(found.status.toLowerCase());
          return found.status === 'PAID' || found.status === 'FAILED';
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
      if (Date.now() - startedAt >= POLL_TIMEOUT_MS) return;
      timer = setTimeout(() => void tick(), POLL_INTERVAL_MS);
    };
    void tick();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [paymentId, initial]);

  return status;
}

/**
 * حدث الشراء يُسجَّل هنا لا عند الضغط على «ادفع»: هذه أول لحظة نعرف فيها أن
 * البوابة سوّت الدفعة فعلاً. والحارس يمنع تكرار الحدث عند إعادة تحميل الصفحة.
 */
function usePurchaseTracking(paid: boolean, paymentId: string | null): void {
  const reported = useRef(false);

  useEffect(() => {
    if (!paid || !paymentId || reported.current) return;
    reported.current = true;
    track(AnalyticsEvent.PURCHASE, { paymentId });
  }, [paid, paymentId]);
}

export function PaymentCallbackClient() {
  const params = useSearchParams();
  const paymentId = params.get('paymentId');
  const status = usePaymentStatus(paymentId, params.get('status'));
  const paid = status === 'paid';
  usePurchaseTracking(paid, paymentId);
  const failed = status === 'failed';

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
            background: paid ? 'var(--bg-tag-green)' : 'var(--bg-tag-red)',
            color: paid ? 'var(--color-success)' : 'var(--color-error)',
            marginBottom: 16,
          }}
        >
          <Icon name={paid ? 'check-circle' : 'x-circle'} size={28} />
        </span>
        <h1 style={{ margin: 0, fontSize: 'var(--fs-h2)' }}>
          {paid ? 'تم تأكيد الدفع' : failed ? 'تعذر الدفع' : 'بانتظار تأكيد الدفع'}
        </h1>
        <p style={{ color: 'var(--text-muted)', lineHeight: 1.8 }}>
          {paid
            ? 'تم تفعيل وصولك. معسكرك في انتظارك — افتحه وابدأ.'
            : failed
              ? 'لم تكتمل عملية الدفع ولم يُخصم منك شيء. يمكنك المحاولة مرة أخرى من صفحة المعسكر.'
              : 'نتحقق من البوابة الآن — تُحدَّث الصفحة تلقائياً خلال ثوانٍ.'}
        </p>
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
            href={paid ? '/student/bootcamps' : '/bootcamps'}
            style={{
              padding: '10px 16px',
              borderRadius: 'var(--radius-button)',
              background: 'var(--color-primary)',
              color: 'var(--text-on-primary)',
              fontWeight: 'var(--fw-bold)',
            }}
          >
            {paid ? 'افتح معسكراتي' : 'تصفّح المعسكرات'}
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
