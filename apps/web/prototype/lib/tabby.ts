/**
 * تقسيط تابي في الواجهة — نصوص معتمدة وخطّافات.
 *
 * رسائل التقسيط (الإعلان والبطاقة) من سكربتات تابي الرسمية وحدها
 * (`lib/tabbyWidgets.ts`): **لا حساب أقساط هنا ولا نصّ مدد ولا رسوم ولا أهلية
 * بالمبلغ** — تابي تحسبها وتعرضها، ونحن نمرّر المبلغ النهائي الحالي فقط.
 *
 * ⚠️ لا مفتاح سرّي هنا ولا في أي ملف واجهة: المفتاح العام وحده يأتي من
 * `GET /payments/methods`.
 */

import { useEffect, useRef, useState } from 'react'
import { BackendError, backendGet, backendPost, ensureFreshSession } from './backendClient'
import { ETRA_AUTH_CHANGED, isEtraSessionAuthed, readBackendAccessToken } from './cartStorage'

/** اسم طريقة الدفع — حرفياً من توثيق تابي. */
export const TABBY_METHOD_NAME = 'ادفع لاحقًا مع تابي'

/** رسالة الإلغاء المعتمدة لصفحة النتيجة. */
export const TABBY_CANCEL_MESSAGE =
  'لقد ألغيت الدفعة. فضلاً حاول مجددًا أو اختر طريقة دفع أخرى.'

/** رسالة الرفض العامة المعتمدة (صفحة النتيجة بعد `failure`). */
export const TABBY_FAILURE_MESSAGE =
  'نأسف، تابي غير قادرة على الموافقة على هذه العملية. الرجاء استخدام طريقة دفع أخرى.'

export const TABBY_BADGE_SRC = '/brand/tabby-badge.svg'

export type TabbyPublicConfig = { publicKey: string; merchantCode: string }

export type PaymentMethods = {
  tabby: { enabled: boolean; publicKey: string | null; merchantCode: string | null }
}

export const NO_TABBY: PaymentMethods = {
  tabby: { enabled: false, publicKey: null, merchantCode: null },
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
 * طرق الدفع — تُشترك بين الإعلان وصفحة الدفع. الفشل يعني «لا تابي»: الشراء
 * بالبطاقة لا يتعطّل بسببه.
 *
 * ### الردّ ملك الجلسة التي طلبته
 *
 * في الوضع التجريبي لا يرى تابي إلا حسابات الفحص، والخادم يقرّر ذلك من الجلسة.
 * فالردّ يُحفظ مع **رمز الوصول الذي أُرسل به** لا مع «مسجّل/زائر»:
 *
 * 1. قبل الطلب تُضمن جلسة صالحة (`ensureFreshSession`) — تجديد الرمز المنتهي
 *    واستعادة الجلسة في تبويب جديد — فلا يُطلب بهويّة زائر وصاحبها مسجّل.
 * 2. أي تغيّر في الجلسة بعدها (تجديد، دخول، خروج، تبديل حساب) يُبطل الردّ
 *    ويُطلب من جديد، فلا يبقى «تابي مطفأ» المجهول بعد أن تُستعاد الجلسة.
 */
type MethodsEntry = { session: string; request: Promise<PaymentMethods> }
let methodsEntry: MethodsEntry | null = null

const ANONYMOUS = 'anonymous'

function currentSession(): string {
  return (isEtraSessionAuthed() && readBackendAccessToken()) || ANONYMOUS
}

export async function loadPaymentMethods(): Promise<PaymentMethods> {
  await ensureFreshSession()
  const session = currentSession()
  if (methodsEntry?.session === session) return methodsEntry.request

  const entry: MethodsEntry = {
    session,
    request: backendGet<PaymentMethods>('/payments/methods', session !== ANONYMOUS)
      .then((value) => (value?.tabby ? value : NO_TABBY))
      .catch(() => {
        // فشلٌ لا يُحفظ: الطلب التالي يحاول من جديد.
        if (methodsEntry === entry) methodsEntry = null
        return NO_TABBY
      }),
  }
  methodsEntry = entry
  return entry.request
}

export function usePaymentMethods(): PaymentMethods | null {
  const [methods, setMethods] = useState<PaymentMethods | null>(null)
  useEffect(() => {
    let latest = 0
    const load = () => {
      const call = ++latest
      void loadPaymentMethods().then((value) => {
        // ردّ جلسة سابقة لا يغطّي ردّ الجلسة الحالية.
        if (call === latest) setMethods(value)
      })
    }
    load()
    window.addEventListener(ETRA_AUTH_CHANGED, load)
    return () => {
      latest = -1
      window.removeEventListener(ETRA_AUTH_CHANGED, load)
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
