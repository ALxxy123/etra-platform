import { useEffect, useRef, useState } from 'react'
import { Modal } from '../Modal/Modal'
import { backendGet, backendPost } from '../../lib/backendClient'
import {
  loadStreamPaySdk,
  mountStreamPayCheckout,
} from '../../lib/streampayEmbed'
import './EmbeddedCheckout.css'

/** كم ننتظر تأكيد البوابة قبل أن نطلب من العميل المتابعة من صفحة النتيجة. */
const POLL_INTERVAL_MS = 3000
const POLL_TIMEOUT_MS = 180_000
/**
 * كل كم نبضة يُطلب من الخادم سؤالُ البوابة نفسها (`/sync`) بدل قراءة قاعدتنا:
 * إن لم يصل الـwebhook لا يبقى المشتري الذي دفع أمام «بانتظار التأكيد».
 */
const GATEWAY_SYNC_EVERY = 5

/** ما يعيده `GET /payments/mine/:id` — حالة صفٍّ واحد لا صفّ الدفعة كاملاً. */
type MyPaymentStatus = { id: string; status: string }

export type EmbeddedCheckoutProps = {
  open: boolean
  /** معرّف الدفعة عندنا — به نستطلع الحالة. */
  paymentId: string
  /** رابط الدفع من StreamPay كما أعاده الخادم. */
  paymentUrl: string
  onClose: () => void
  /** يُنادى عند تأكيد الخادم للدفع. */
  onPaid: () => void
}

/**
 * الدفع داخل إترا بدل التحويل لنطاق البوابة.
 *
 * **مصدر الحقيقة هو الخادم لا الإطار.** توثيق StreamPay لا يذكر حدثاً للنجاح
 * أو الفشل، ولو ذكره لما اعتمدنا عليه في منح وصول مدفوع: رسالة من إطار في
 * المتصفّح ليست إثباتاً للدفع. فنستطلع `/payments/mine/:id` حتى يؤكّد الـwebhook
 * الموقَّع الحالة — وهو المسار نفسه الذي تعتمده صفحة النتيجة.
 *
 * والمسار مفرد لا قائمة: كان الاستطلاع يجلب `/payments/mine` — **تاريخ
 * المستخدم كلّه** — كل ثلاث ثوانٍ ليقرأ منه صفّاً واحداً بـ`find`.
 */
export function EmbeddedCheckout({
  open,
  paymentId,
  paymentUrl,
  onClose,
  onPaid,
}: EmbeddedCheckoutProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [sdkFailed, setSdkFailed] = useState(false)
  const [timedOut, setTimedOut] = useState(false)

  // تركيب إطار الدفع
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setSdkFailed(false)

    void loadStreamPaySdk()
      .then((sdk) => {
        if (cancelled || !containerRef.current) return
        mountStreamPayCheckout(sdk, {
          paymentLink: paymentUrl,
          container: containerRef.current,
        })
      })
      .catch(() => {
        if (!cancelled) setSdkFailed(true)
      })

    return () => {
      cancelled = true
    }
  }, [open, paymentUrl])

  // استطلاع حالة الدفعة من الخادم
  useEffect(() => {
    if (!open || !paymentId) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const startedAt = Date.now()
    let polls = 0
    setTimedOut(false)

    async function settled(): Promise<boolean> {
      try {
        // الأولى قراءة من قاعدتنا: المشتري لم يدفع بعد لحظة فتح النافذة.
        polls += 1
        const payment = polls % GATEWAY_SYNC_EVERY === 0
          ? await backendPost<MyPaymentStatus>(`/payments/mine/${paymentId}/sync`, {})
          : await backendGet<MyPaymentStatus>(
          `/payments/mine/${paymentId}`,
        )
        if (payment.status === 'PAID') {
          if (!cancelled) onPaid()
          return true
        }
        // الفشل لا يُغلق النافذة: البوابة تسمح بمحاولة أخرى بالبطاقة نفسها.
        return false
      } catch {
        /*
         * جلسة منتهية أو شبكة — نُعيد المحاولة ضمن المهلة. و٤٠٤ يُعامَل
         * معاملتها: لا يُنهي الاستطلاع فوراً لكنه **لا يجعله أبدياً** —
         * `POLL_TIMEOUT_MS` أدناه هو الحدّ، وبعده تظهر رسالة المتابعة.
         */
        return false
      }
    }

    const tick = async () => {
      if (cancelled) return
      if (await settled()) return
      if (Date.now() - startedAt >= POLL_TIMEOUT_MS) {
        if (!cancelled) setTimedOut(true)
        return
      }
      timer = setTimeout(() => void tick(), POLL_INTERVAL_MS)
    }
    timer = setTimeout(() => void tick(), POLL_INTERVAL_MS)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [open, paymentId, onPaid])

  return (
    <Modal open={open} title="إتمام الدفع" onClose={onClose}>
      {sdkFailed ? (
        /*
         * مانع الإعلانات يحجب سكربتات الدفع كثيراً. الحجب ليس نهاية الشراء:
         * رابط الدفع نفسه يعمل مستضافاً، فيُعرض بدل نافذة فارغة بلا تفسير.
         */
        <div className="embedded-checkout__fallback" role="alert">
          <p>
            تعذّر تحميل نموذج الدفع داخل الصفحة — قد يكون مانع إعلانات أو إضافة
            في متصفّحك تحجبه.
          </p>
          <a
            className="etra-btn etra-btn--primary etra-btn--md"
            href={paymentUrl}
          >
            أكمل الدفع في صفحة آمنة
          </a>
        </div>
      ) : (
        <>
          <div
            ref={containerRef}
            className="embedded-checkout__frame"
            data-testid="streampay-container"
          />
          {timedOut ? (
            <p className="embedded-checkout__note" role="status">
              لم يصلنا تأكيد الدفع بعد. إن أتممت العملية فستجد وصولك في «معسكراتي»
              خلال دقائق، ولن يُخصم مبلغ مرّتين.
            </p>
          ) : null}
          {/*
           * مخرج دائم لا احتياطيّ عند الفشل فقط.
           *
           * حجب الإطار — بخلاف فشل السكربت — **لا يمكن رصده**: `onerror` لا
           * يُطلق على إطار مغاير الأصل، فلا حالة نقلبها لعرض البديل. وخطوة
           * 3-D Secure قد تُبحر بالإطار إلى نطاق ACS بنكيّ غير معروف مسبقاً
           * فيُحجب بعد إدخال البطاقة. فمن يرى مستطيلاً فارغاً يحتاج مخرجاً
           * ظاهراً أصلاً، وإلا هجر الشراء صامتاً — وهو ما حدث فعلاً.
           */}
          <p className="embedded-checkout__note">
            لا يظهر نموذج البطاقة؟{' '}
            <a href={paymentUrl}>أكمل الدفع في صفحة البوابة الآمنة</a>.
          </p>
        </>
      )}
      <p className="embedded-checkout__trust">
        الدفع يتمّ لدى بوابة مرخّصة، وبيانات بطاقتك لا تمرّ عبر خوادم إترا.
      </p>
    </Modal>
  )
}
