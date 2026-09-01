/**
 * خطّ سؤال الكوبون قبل الدفع — حالة وتحقّق، بلا JSX.
 *
 * التسلسل كما يتصوّره المشتري: يضغط «سجّل الآن» فيُسأل «هل لديك كوبون؟».
 * «نعم» يفتح حقل الرمز، و«لا» تُمرّره إلى بوابة الدفع مباشرة. والسعر بعد
 * التطبيق **من `/payments/quote` كما هو** — الواجهة لا تطرح ولا تضرب،
 * فما يُعرض هنا هو ما سيُحاسَب به فعلاً.
 */

import { useState } from 'react'
import {
  backendErrorMessage,
  backendPost,
} from './backendClient'
import type { CheckoutQuote } from './checkoutQuote'

export type CouponStage = 'idle' | 'ask' | 'entry' | 'applied'

export type CouponFlow = {
  stage: CouponStage
  code: string
  quote: CheckoutQuote | null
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
}

export function useCouponFlow(courseId: string | null): CouponFlow {
  const [stage, setStage] = useState<CouponStage>('idle')
  const [code, setCodeState] = useState('')
  const [quote, setQuote] = useState<CheckoutQuote | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  return {
    stage,
    code,
    quote,
    error,
    busy,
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
    apply: async () => {
      if (!courseId) return
      const trimmed = code.trim()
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
    },
  }
}
