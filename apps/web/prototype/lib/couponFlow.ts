/**
 * خطّ سؤال الكوبون قبل الدفع — حالة وتحقّق، بلا JSX.
 *
 * التسلسل كما يتصوّره المشتري: يضغط «سجّل الآن» فيُسأل «هل لديك كوبون؟».
 * «نعم» يفتح حقل الرمز، و«لا» تُمرّره إلى بوابة الدفع مباشرة. والسعر بعد
 * التطبيق **من `/payments/quote` كما هو** — الواجهة لا تطرح ولا تضرب،
 * فما يُعرض هنا هو ما سيُحاسَب به فعلاً.
 */

import { useEffect, useState } from 'react'
import {
  backendErrorMessage,
  backendPost,
} from './backendClient'
import { isCheckoutQuote, type CheckoutQuote } from './checkoutQuote'

export type CouponStage = 'idle' | 'ask' | 'entry' | 'applied'

export type CouponFlow = {
  stage: CouponStage
  code: string
  quote: CheckoutQuote | null
  /**
   * التسعيرة المعتمدة الآن: بالكوبون إن طُبّق، وإلا التسعيرة الأساسية (خصم
   * الطالب محسوب فيها) لمن سجّل دخوله. `null` قبل وصولها أو للزائر.
   */
  current: CheckoutQuote | null
  /**
   * التسعيرة الأساسية جارية الطلب لأول مرة لهذا المعسكر. يُنتظر خلالها فقط
   * (لا وميض)؛ وبعد فشلها يُعرض سعر الكتالوج كما لو لم تُطلب.
   */
  basePending: boolean
  error: string | null
  busy: boolean
  /** يفتح سؤال «هل لديك كوبون؟» */
  ask: () => void
  /** يغلقه ويعيد زرّ الشراء كما كان */
  cancel: () => void
  /** من «مطبَّق» إلى الحقل لتعديل الرمز */
  edit: () => void
  /** ينزع الكوبون المطبَّق ويعيد الحقل فارغاً */
  clear: () => void
  setCode: (value: string) => void
  /** يتحقق من الرمز ويحسب الخصم من الخادم — بلا أي كتابة */
  apply: () => Promise<void>
  /** يعيد طلب التسعيرة (الأساسية والمطبَّقة) — بعد أن يرفض الخادم مبلغاً تغيّر. */
  refresh: () => void
}

export function useCouponFlow(
  courseId: string | null,
  /** `quoteBase`: اطلب التسعيرة الأساسية (لمن سجّل دخوله — الزائر لا خصم له). */
  options: { quoteBase?: boolean } = {},
): CouponFlow {
  const [stage, setStage] = useState<CouponStage>('idle')
  const [code, setCodeState] = useState('')
  const [quote, setQuote] = useState<CheckoutQuote | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [base, setBase] = useState<{ courseId: string; quote: CheckoutQuote | null } | null>(null)
  const [version, setVersion] = useState(0)
  const quoteBase = Boolean(options.quoteBase)

  useEffect(() => {
    if (!courseId || !quoteBase) return
    let cancelled = false
    backendPost<CheckoutQuote>('/payments/quote', { courseId })
      .then((result) => {
        // ردّ غير صالح الشكل لا يُعتمد: يُعامل كالفشل — سعر الكتالوج حتى يحسم الخادم عند الدفع.
        if (!cancelled) setBase({ courseId, quote: isCheckoutQuote(result) ? result : null })
      })
      // فشلها لا يمنع الشراء: يُعرض سعر الكتالوج، ويُحسب المستحقّ على الخادم عند الدفع.
      .catch(() => {
        if (!cancelled) setBase((previous) => (previous?.courseId === courseId ? previous : { courseId, quote: null }))
      })
    return () => {
      cancelled = true
    }
  }, [courseId, quoteBase, version])

  const baseQuote = quoteBase && base?.courseId === courseId ? base.quote : null
  const basePending = quoteBase && Boolean(courseId) && base?.courseId !== courseId

  const apply = async (rawCode = code) => {
    if (!courseId) return
    const trimmed = rawCode.trim()
    if (trimmed.length < 3) {
      setError('أدخل رمز الكوبون كما أُرسل إليك.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await backendPost<CheckoutQuote>('/payments/quote', {
        courseId,
        couponCode: trimmed,
      })
      setQuote(result)
      setStage('applied')
    } catch (err) {
      // رسالة الرفض من الخادم عربية ومفهومة («انتهت صلاحية…») — تُعرض كما هي.
      setError(backendErrorMessage(err, 'تعذّر التحقّق من الكوبون. حاول مجدداً.'))
    } finally {
      setBusy(false)
    }
  }

  return {
    stage,
    code,
    quote,
    current: stage === 'applied' && quote ? quote : baseQuote,
    basePending,
    error,
    busy,
    refresh: () => {
      setVersion((value) => value + 1)
      if (stage === 'applied') void apply(code)
    },
    ask: () => {
      setError(null)
      setStage('ask')
    },
    cancel: () => {
      setStage('idle')
      setError(null)
    },
    edit: () => {
      setStage('entry')
      setError(null)
    },
    clear: () => {
      setQuote(null)
      setCodeState('')
      setStage('entry')
      setError(null)
    },
    setCode: (value) => {
      setCodeState(value)
      setError(null)
    },
    apply: () => apply(),
  }
}
