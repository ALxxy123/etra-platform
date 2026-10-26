import { useEffect, useState } from 'react'
import { backendPost } from './backendClient'
import type { CheckoutQuote } from './checkoutQuote'
import { useStudentWalletCapabilities } from './studentWalletAvailability'

/**
 * الكاش باك الذي يعد به الخادم لهذه العملية — حقل `cashback` في ردّ
 * `POST /payments/quote`. الواجهة لا تحسب منه شيئاً: المبلغ يأتي مضروباً
 * بالنسبة ومقيَّداً بالسقف على المبلغ النقدي الفعلي بعد الخصومات.
 */
export type CashbackOffer = NonNullable<CheckoutQuote['cashback']>

/**
 * يجلب عرض الكاش باك للطالب المسجَّل دخوله وحده، ويعود `null` بصمت في كل حالة
 * لا يَعِد فيها الخادم بشيء: الميزة مطفأة أو الحساب خارج الإطلاق التدريجي أو
 * المعسكر مستثنى أو فشل النداء. فشلُ عرضٍ ترويجي لا يجوز أن يعطّل صفحة الشراء.
 */
export function useCashbackOffer(params: {
  courseId: string | null
  couponCode?: string
  useWallet?: boolean
}): CashbackOffer | null {
  const { courseId, couponCode = '', useWallet = false } = params
  const capabilities = useStudentWalletCapabilities()
  const enabled =
    capabilities.status === 'success' &&
    capabilities.data.cashbackEnabled &&
    capabilities.data.creditsEnabled
  const [offer, setOffer] = useState<CashbackOffer | null>(null)

  useEffect(() => {
    let cancelled = false
    setOffer(null)
    if (!enabled || !courseId) return
    backendPost<CheckoutQuote>('/payments/quote', {
      courseId,
      ...(couponCode ? { couponCode } : {}),
      ...(useWallet ? { useWallet: true } : {}),
    })
      .then((quote) => {
        if (!cancelled) setOffer(quote.cashback ?? null)
      })
      .catch(() => {
        if (!cancelled) setOffer(null)
      })
    return () => {
      cancelled = true
    }
  }, [enabled, courseId, couponCode, useWallet])

  return offer
}
