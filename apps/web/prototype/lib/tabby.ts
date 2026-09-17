/**
 * تقسيط تابي في الواجهة — نصوص معتمدة ودوال خالصة وخطّافان.
 *
 * ### لماذا لا نحمّل سكربتات الإعلان من تابي
 *
 * سكربتا تابي (promo/card) يحقنان `<style>` فيُرفضان تحت سياسة إترا (`style-src` بلا
 * `'unsafe-inline'`) — رُصد في متصفح: ٣٨ كتلة نمط محجوبة وبطاقة بلا تنسيق.
 * فالإعلان مكوّن منّا بنص تابي المعتمد، و«اعرف المزيد» يفتح صفحتهم المستضافة
 * في إطار. هذا البديل موثَّق عندهم لهذه الحالة بالذات.
 *
 * ⚠️ لا مفتاح سرّي هنا ولا في أي ملف واجهة: المفتاح العام وحده يأتي من
 * `GET /payments/methods`.
 */

import { useEffect, useRef, useState } from 'react'
import { BackendError, backendGet, backendPost } from './backendClient'
import { isEtraSessionAuthed } from './cartStorage'

/** اسم طريقة الدفع — حرفياً من توثيق تابي. */
export const TABBY_METHOD_NAME = 'ادفع لاحقًا مع تابي'

/** رسالة الإلغاء المعتمدة لصفحة النتيجة. */
export const TABBY_CANCEL_MESSAGE =
  'لقد ألغيت الدفعة. فضلاً حاول مجددًا أو اختر طريقة دفع أخرى.'

/** رسالة الرفض العامة المعتمدة (صفحة النتيجة بعد `failure`). */
export const TABBY_FAILURE_MESSAGE =
  'نأسف، تابي غير قادرة على الموافقة على هذه العملية. الرجاء استخدام طريقة دفع أخرى.'

export const TABBY_BADGE_SRC = '/brand/tabby-badge.svg'

const POPUP_BASE = 'https://checkout.tabby.sa/promos/product-page/installments/ar/'

export type TabbyPublicConfig = { publicKey: string; merchantCode: string }

export type PaymentMethods = {
  tabby: { enabled: boolean; publicKey: string | null; merchantCode: string | null }
}

export const NO_TABBY: PaymentMethods = {
  tabby: { enabled: false, publicKey: null, merchantCode: null },
}

/**
 * القسط الشهري في نص تابي المعتمد: `الإجمالي × 1.015 ÷ 4` (معادلتهم).
 * يُقرَّب إلى هللتين كما يُعرض.
 */
export function tabbyMonthlyAmount(total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0
  return Math.round(((total * 1.015) / 4) * 100) / 100
}

/** صفحة «اعرف المزيد» المستضافة لدى تابي (جدول الدفعات للمبلغ). */
export function tabbyPopupUrl(config: TabbyPublicConfig, total: number): string {
  const params = new URLSearchParams({
    price: Math.max(0, total).toFixed(2),
    currency: 'SAR',
    merchant_code: config.merchantCode,
    public_key: config.publicKey,
  })
  return `${POPUP_BASE}?${params.toString()}`
}

export function tabbyConfigOf(methods: PaymentMethods | null): TabbyPublicConfig | null {
  const tabby = methods?.tabby
  if (!tabby?.enabled || !tabby.publicKey || !tabby.merchantCode) return null
  return { publicKey: tabby.publicKey, merchantCode: tabby.merchantCode }
}

/** جوال سعودي كما يقبله الخادم — للتحقق قبل الإرسال لا بدلاً منه. */
export function isSaudiMobile(input: string): boolean {
  return /^(?:\+?966|0)?5\d{8}$/.test(input.replace(/[\s()-]/g, ''))
}

/**
 * طرق الدفع مرّة لكل تحميل صفحة (ولكل حالة دخول) — تُشترك بين الإعلان وصفحة
 * الدفع. الفشل يعني «لا تابي»: الشراء بالبطاقة لا يتعطّل بسببه.
 *
 * تُطلب بالجلسة حين توجد: في الوضع التجريبي لا يرى تابي إلا حسابات الفحص،
 * والخادم يقرّر ذلك من الجلسة لا من المتصفّح.
 */
const methodsRequests = new Map<boolean, Promise<PaymentMethods>>()

function loadPaymentMethods(): Promise<PaymentMethods> {
  const authed = isEtraSessionAuthed()
  let request = methodsRequests.get(authed)
  if (!request) {
    request = backendGet<PaymentMethods>('/payments/methods', authed)
      .then((value) => (value?.tabby ? value : NO_TABBY))
      .catch(() => {
        methodsRequests.delete(authed)
        return NO_TABBY
      })
    methodsRequests.set(authed, request)
  }
  return request
}

export function usePaymentMethods(): PaymentMethods | null {
  const [methods, setMethods] = useState<PaymentMethods | null>(null)
  useEffect(() => {
    let cancelled = false
    void loadPaymentMethods().then((value) => {
      if (!cancelled) setMethods(value)
    })
    return () => {
      cancelled = true
    }
  }, [])
  return methods
}

export type TabbyEligibility =
  | { available: true; needsPhone: false }
  | { available: false; needsPhone: true }
  | { available: false; needsPhone: false; reason: string; message: string }

export type EligibilityState = {
  status: 'idle' | 'checking' | 'ready'
  result: TabbyEligibility | null
}

const ELIGIBILITY_DEBOUNCE_MS = 400

/**
 * الفحص المسبق عند فتح الدفع وعند تغيّر المبلغ أو الكوبون أو الجوال.
 *
 * **يفشل مفتوحاً** كما توصي تابي: خطأ شبكة ⇒ الخيار متاح، والجلسة عند الشراء
 * تفحص من جديد. والجوال يُرسل فقط حين يبدو صالحاً — كل حرف يُكتب ليس طلباً.
 */
export function useTabbyEligibility(args: {
  enabled: boolean
  courseId: string | null
  couponCode?: string
  phone?: string
}): EligibilityState {
  const { enabled, courseId, couponCode } = args
  const phone = args.phone && isSaudiMobile(args.phone) ? args.phone : undefined
  const key = enabled && courseId ? `${courseId}|${couponCode ?? ''}|${phone ?? ''}` : null
  const [state, setState] = useState<{ key: string | null } & EligibilityState>({
    key: null,
    status: 'idle',
    result: null,
  })
  const latest = useRef(key)
  latest.current = key

  useEffect(() => {
    if (!key || !courseId) return
    const timer = window.setTimeout(() => {
      setState((prev) => ({ ...prev, key, status: 'checking' }))
      backendPost<TabbyEligibility>('/payments/tabby/eligibility', {
        courseId,
        ...(couponCode ? { couponCode } : {}),
        ...(phone ? { phone } : {}),
      })
        .then((result) => {
          if (latest.current === key) setState({ key, status: 'ready', result })
        })
        .catch((error: unknown) => {
          if (latest.current !== key) return
          // ٤٠٠ = الخادم رفض الجوال ⇒ يُطلب من جديد. وما سواه (شبكة، ٤٠١
          // لزائر، ٥xx) يفشل مفتوحاً: الجلسة عند الشراء تفحص من جديد.
          const fallback: TabbyEligibility =
            error instanceof BackendError && error.status === 400
              ? { available: false, needsPhone: true }
              : { available: true, needsPhone: false }
          setState({ key, status: 'ready', result: fallback })
        })
    }, ELIGIBILITY_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [key, courseId, couponCode, phone])

  if (!key) return { status: 'idle', result: null }
  if (state.key !== key) return { status: 'checking', result: null }
  return { status: state.status, result: state.result }
}
