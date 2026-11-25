/**
 * تقسيط تابي في الواجهة — نصوص معتمدة وخطّافات.
 *
 * رسائل التقسيط (الإعلان والبطاقة) من سكربتات تابي الرسمية وحدها
 * (`lib/tabbyWidgets.ts`): **لا حساب أقساط هنا ولا نصّ مدد ولا رسوم ولا حدود
 * تابي نفسها** — تابي تحسبها وتعرضها، ونحن نمرّر المبلغ النهائي الحالي فقط.
 *
 * ### حدّ المنصة (١٠١ ريال افتراضياً) — من يقرّره
 *
 * **الخادم وحده**: يفرضه عند إنشاء الجلسة ويجيب عنه في فحص الأهلية، فخيار
 * الدفع يُعرض بجوابه لا بحساب هنا. الإعلان التسويقي وحده (يراه الزائر بلا
 * تسعيرة) يقارن محلياً — بالدالة المشتركة نفسها التي يستعملها الخادم
 * (`@etra/validators`) وبالحدّ الذي أعلنه الخادم، لا برقم مكتوب هنا.
 *
 * ⚠️ لا مفتاح سرّي هنا ولا في أي ملف واجهة: المفتاح العام وحده يأتي من
 * `GET /payments/methods`.
 */

import { useEffect, useRef, useState } from 'react'
import { evaluatePaymentAmount, PAYMENT_ERROR_CODES, sarToMinor } from '@etra/validators'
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
  tabby: {
    enabled: boolean
    publicKey: string | null
    merchantCode: string | null
    /** حدّ المنصة بالهللة كما أعلنه الخادم — للإعلان وحده. غيابه ⇒ لا إعلان. */
    minAmountMinor?: number | null
  }
}

export const NO_TABBY: PaymentMethods = {
  tabby: { enabled: false, publicKey: null, merchantCode: null, minAmountMinor: null },
}

/**
 * هل يُعلَن التقسيط لهذا المبلغ؟ للإعلان التسويقي وحده — خيار الدفع يتبع
 * جواب الخادم (`useTabbyEligibility`)، والخادم يرفض ما دون الحدّ أياً كان.
 *
 * يفشل مغلقاً: بلا حدّ معلن (خادم أقدم، ردّ ناقص) لا يُعلَن ما قد لا يُتاح.
 */
export function tabbyAdvertisable(methods: PaymentMethods | null, amount: number): boolean {
  const min = methods?.tabby.minAmountMinor
  if (!tabbyConfigOf(methods) || typeof min !== 'number') return false
  const minor = sarToMinor(amount)
  return minor !== null && evaluatePaymentAmount(minor, { minAmountMinor: min, maxAmountMinor: null }).eligible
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
/**
 * ### مدة الصلاحية وإعادة التحقق
 *
 * الردّ يحمل حدّ التقسيط (`minAmountMinor`) الذي يغيّره الأدمن، فلا يُحفظ طوال
 * الجلسة: بعد `METHODS_TTL_MS` يصير **قديماً**، ويُعاد طلبه عند الحاجة فقط —
 * فتح مكوّن، عودة التبويب للواجهة (focus/visibility)، أو إبطال صريح
 * (`invalidatePaymentMethods`: حفظ الإعدادات، أو ٤٢٢ بحدّ مختلف). لا استطلاع
 * دوري، فلا إغراق للخادم.
 *
 * - **قديم أثناء التحديث** (stale-while-revalidate): المعروض يبقى حتى يصل الجديد،
 *   فلا وميض ولا اختفاء مؤقت للإعلان.
 * - **طلب واحد** لكل جلسة في كل لحظة: المتزامنون يتشاركونه.
 * - **ردٌّ متأخر لا يغلب أحدث منه**: يُطبَّق ردّ الطلب الأحدث للجلسة الحالية وحده.
 * - **الفشل لا يُحفظ** ولا يُعرض ردٌّ لم يؤكّده الخادم (fail closed): «لا تابي».
 * - الخادم يبقى الحَكَم: هذا كاش عرض؛ الشراء يُفحص على الخادم بحدّ طازج.
 */
export const METHODS_TTL_MS = 2 * 60_000

type MethodsEntry = {
  session: string
  request: Promise<PaymentMethods>
  /** وقت وصول الردّ؛ `null` والطلب جارٍ، و`0` بعد إبطال صريح. */
  fetchedAt: number | null
}
let methodsEntry: MethodsEntry | null = null
const methodsListeners = new Set<() => void>()

const ANONYMOUS = 'anonymous'

function currentSession(): string {
  return (isEtraSessionAuthed() && readBackendAccessToken()) || ANONYMOUS
}

function notifyMethods(): void {
  for (const listener of [...methodsListeners]) listener()
}

export async function loadPaymentMethods(options: { force?: boolean } = {}): Promise<PaymentMethods> {
  await ensureFreshSession()
  const session = currentSession()
  const cached = methodsEntry?.session === session ? methodsEntry : null
  if (cached && !options.force) {
    // جارٍ ⇒ يُشارَك. حديث ⇒ يُعاد كما هو.
    if (cached.fetchedAt === null || Date.now() - cached.fetchedAt < METHODS_TTL_MS) return cached.request
  }

  const entry: MethodsEntry = {
    session,
    fetchedAt: null,
    request: backendGet<PaymentMethods>('/payments/methods', session !== ANONYMOUS)
      .then((value) => {
        const methods = value?.tabby ? value : NO_TABBY
        // ردّ طلبٍ أُستبدل (جلسة أخرى، أو طلب أحدث) لا يُحفظ ولا يُبثّ.
        if (methodsEntry === entry) {
          entry.fetchedAt = Date.now()
          notifyMethods()
        }
        return methods
      })
      .catch(() => {
        // فشلٌ لا يُحفظ: الطلب التالي يحاول من جديد.
        if (methodsEntry === entry) methodsEntry = null
        return NO_TABBY
      }),
  }
  methodsEntry = entry
  return entry.request
}

/**
 * يُعلَّم الردّ المحفوظ قديماً ويُبلَّغ المكوّنات فتطلبه من جديد (طلب واحد مشترك).
 * بعد حفظ الإعدادات، أو حين يردّ الخادم بحدّ غير الذي تعرضه الواجهة.
 */
export function invalidatePaymentMethods(): void {
  if (methodsEntry && methodsEntry.fetchedAt !== null) methodsEntry.fetchedAt = 0
  notifyMethods()
}

export function usePaymentMethods(): PaymentMethods | null {
  const [methods, setMethods] = useState<PaymentMethods | null>(null)
  useEffect(() => {
    let latest = 0
    const load = () => {
      const call = ++latest
      void loadPaymentMethods().then((value) => {
        // ردّ جلسة سابقة أو طلب أقدم لا يغطّي ما بعده.
        if (call === latest) setMethods(value)
      })
    }
    // العودة إلى التبويب: يُعاد الطلب فقط إن صار المحفوظ قديماً.
    const onVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') load()
    }
    load()
    methodsListeners.add(load)
    window.addEventListener(ETRA_AUTH_CHANGED, load)
    window.addEventListener('focus', onVisible)
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
    return () => {
      latest = -1
      methodsListeners.delete(load)
      window.removeEventListener(ETRA_AUTH_CHANGED, load)
      window.removeEventListener('focus', onVisible)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  return methods
}

export type TabbyEligibility =
  | { available: true; needsPhone: false }
  | { available: false; needsPhone: true }
  | { available: false; needsPhone: false; reason: string; message: string }

/** قاعدة المنصة: المبلغ النهائي خارج حدود التقسيط ⇒ الخيار **يُخفى** لا يُعطَّل. */
export const TABBY_AMOUNT_NOT_ELIGIBLE = 'amount_not_eligible'
/** تعذّر التحقق من الأهلية (شبكة، ٥xx، ٤٢٩) ⇒ لا يُعرض خيارٌ لم يُتحقَّق منه. */
export const TABBY_UNVERIFIED = 'unverified'

/**
 * تصنيف فشل فحص الأهلية **بالرمز الثابت** لا برقم الحالة:
 * - `TABBY_PHONE_REQUIRED` ⇒ يُطلب الجوال (الحالة الوحيدة التي يحتاج فيها
 *   المشتري أن يفعل شيئاً).
 * - `TABBY_UNAVAILABLE` ⇒ تابي غير متاح لهذا الحساب: يُخفى.
 * - كل ما سواه — كوبون رُفض، تحقق، ٤٢٩، ٥xx، شبكة — يفشل **مغلقاً**: لا يُعرض
 *   خيارٌ لم يؤكّد الخادم أهلية مبلغه. البطاقة لا تتأثّر، وتغيّر المبلغ أو
 *   الكوبون يعيد الفحص. (فحص تابي المسبق نفسه يفشل مفتوحاً، لكن على الخادم.)
 */
export function eligibilityFromError(error: unknown): TabbyEligibility {
  if (error instanceof BackendError && error.code === PAYMENT_ERROR_CODES.TABBY_PHONE_REQUIRED) {
    return { available: false, needsPhone: true }
  }
  return { available: false, needsPhone: false, reason: TABBY_UNVERIFIED, message: '' }
}

/** أسباب تُخفي الخيار كلّياً؛ وما سواها (رفض تابي) يُعطّله برسالته المعتمدة. */
const HIDDEN_REASONS = new Set([TABBY_AMOUNT_NOT_ELIGIBLE, TABBY_UNVERIFIED])

export type TabbyOptionView = {
  /** يُصيَّر خيار تابي أصلاً؟ */
  visible: boolean
  /** فحصٌ جارٍ لهذا المبلغ — لا خيار يُعرض قبل جواب الخادم. */
  pending: boolean
  /** رسالة رفضٍ يُعطَّل بها الخيار الظاهر. */
  rejection: string | null
  needsPhone: boolean
  /** يصلح إرسال الطلب بتابي الآن. */
  ready: boolean
  /** تابي مختار وصار غير متاح نهائياً ⇒ يُعاد الاختيار إلى البطاقة. */
  deselect: boolean
}

/**
 * ما يعرضه خيار تابي — دالة خالصة، والمكوّن يصيّرها كما هي.
 *
 * - لا ظهور قبل جواب الخادم **لهذا المبلغ**: لا وميض لخيار قد يُسحب بعد لحظة.
 * - المبلغ غير المؤهَّل (أو تعذّر التحقق) ⇒ مخفيّ، ويُلغى اختياره.
 * - رفض تابي (الفحص المسبق أو ٤٢٢ عند الإنشاء) ⇒ ظاهر معطّل برسالته.
 * - الفحص الجاري لا يُلغي الاختيار: كوبونٌ يُبقي المبلغ مؤهَّلاً لا يُسقط تابي.
 */
export function tabbyOptionView(input: {
  configured: boolean
  eligibility: EligibilityState
  declinedMessage: string | null
  selected: boolean
  phone: string
}): TabbyOptionView {
  const { configured, eligibility, declinedMessage, selected, phone } = input
  const result = eligibility.status === 'ready' ? eligibility.result : null
  const pending = configured && eligibility.status === 'checking'
  const hidden =
    !configured ||
    eligibility.status === 'idle' ||
    !result ||
    (!result.available && !result.needsPhone && HIDDEN_REASONS.has(result.reason))
  const rejection = hidden
    ? null
    : (declinedMessage ??
      (result && !result.available && !result.needsPhone ? result.message : null))
  const needsPhone = !hidden && Boolean(result && !result.available && result.needsPhone)
  const ready = !hidden && !rejection && (!needsPhone || isSaudiMobile(phone))
  const definitivelyUnavailable = !pending && (hidden || Boolean(rejection))
  return {
    visible: !hidden,
    pending,
    rejection,
    needsPhone,
    ready,
    deselect: selected && definitivelyUnavailable,
  }
}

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
  /**
   * المبلغ المعروض — جزءٌ من المفتاح لا من الطلب: الخادم يحسب المبلغ بنفسه،
   * لكن أي تغيّر فيما يراه المشتري (خصم طالب، سعر حُدّث) يعيد السؤال.
   */
  amount?: number
  /** يزيده المكوّن الأب ليُعاد الفحص بلا تغيّر ظاهر (٤٢٢ من الخادم بمبلغ تغيّر). */
  recheck?: number
}): EligibilityState {
  const { enabled, courseId, couponCode } = args
  const phone = args.phone && isSaudiMobile(args.phone) ? args.phone : undefined
  const amountKey = args.amount === undefined ? '' : String(sarToMinor(args.amount) ?? 'x')
  const key =
    enabled && courseId
      ? `${courseId}|${couponCode ?? ''}|${phone ?? ''}|${amountKey}|${args.recheck ?? 0}`
      : null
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
          setState({ key, status: 'ready', result: eligibilityFromError(error) })
        })
    }, ELIGIBILITY_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [key, courseId, couponCode, phone])

  if (!key) return { status: 'idle', result: null }
  if (state.key !== key) return { status: 'checking', result: null }
  return { status: state.status, result: state.result }
}
