/**
 * منطق عرض لوحة السفير — نقيّ يُختبر بلا متصفّح. الأرقام كلها من الخادم؛
 * هنا الصياغة وحدها.
 */

export type AmbassadorTier = { minSales: number; amount: number }

export type AmbassadorDashboard = {
  code: string
  isActive: boolean
  tiers: AmbassadorTier[]
  minPayout: number
  refundWindowDays: number
  currentPeriod: {
    period: string
    qualifiedSales: number
    tierAmount: number
    nextTier: { minSales: number; amount: number; remaining: number } | null
    settlesAt: string
  }
  pendingPeriod: {
    period: string
    qualifiedSales: number
    tierAmount: number
    settlesAt: string
  } | null
  totals: { activeSales: number; voidedSales: number; legacyReferrals: number }
  balance: { earned: number; paid: number; inFlight: number; available: number }
  bank: {
    accountName: string | null
    bankName: string | null
    iban: string | null
    complete: boolean
  }
}

/** «أكتوبر ٢٠٢٦» من `2026-10`. */
export function periodLabel(period: string): string {
  const [year, month] = period.split('-').map(Number)
  if (!year || !month) return period
  return new Intl.DateTimeFormat('ar-SA', {
    month: 'long',
    year: 'numeric',
    calendar: 'gregory',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 15)))
}

export function riyadhDate(value: string | Date): string {
  return new Intl.DateTimeFormat('ar-SA', {
    dateStyle: 'medium',
    calendar: 'gregory',
    timeZone: 'Asia/Riyadh',
  }).format(new Date(value))
}

/** صياغة الجمع العربي للعمليات. */
export function salesCount(count: number): string {
  const n = count.toLocaleString('ar-SA')
  if (count === 0) return 'لا عمليات'
  if (count === 1) return 'عملية واحدة'
  if (count === 2) return 'عمليتان'
  if (count <= 10) return `${n} عمليات`
  return `${n} عملية`
}

/**
 * التقدّم نحو الشريحة التالية (٠–١٠٠) — يُقاس من بداية الشريحة الحالية لا
 * من الصفر، فيتحرّك الشريط مع كل عملية.
 */
export function tierProgress(
  sales: number,
  tiers: AmbassadorTier[],
): number {
  const sorted = [...tiers].sort((a, b) => a.minSales - b.minSales)
  const next = sorted.find((tier) => sales < tier.minSales)
  if (!next) return 100
  const floor = [...sorted].reverse().find((tier) => sales >= tier.minSales)?.minSales ?? 0
  const span = next.minSales - floor
  return span > 0 ? Math.round(((sales - floor) / span) * 100) : 0
}

/** لماذا لا يُطلب الصرف الآن — `null` حين يُتاح. */
export function payoutBlocker(dashboard: AmbassadorDashboard): string | null {
  if (!dashboard.isActive) return 'حساب السفير موقوف حالياً — تواصل مع الدعم.'
  if (dashboard.balance.inFlight > 0) return 'لديك طلب صرف قيد التحويل.'
  if (!dashboard.bank.complete) return 'أضف بيانات حسابك البنكي أولاً.'
  if (dashboard.balance.available < dashboard.minPayout)
    return `يُتاح الصرف عند بلوغ رصيدك ${dashboard.minPayout.toLocaleString('ar-SA')} ر.س.`
  return null
}

export const SALE_STATUS: Record<string, { text: string; tone: 'success' | 'gray' }> = {
  ACTIVE: { text: 'محتسبة', tone: 'success' },
  VOIDED: { text: 'مستردّة', tone: 'gray' },
}

export const PAYOUT_STATUS: Record<
  string,
  { text: string; tone: 'warning' | 'brand' | 'success' | 'error' }
> = {
  PENDING: { text: 'بانتظار المراجعة', tone: 'warning' },
  PROCESSING: { text: 'قيد التحويل', tone: 'brand' },
  PAID: { text: 'حُوّل', tone: 'success' },
  FAILED: { text: 'مرفوض — عاد لرصيدك', tone: 'error' },
}

export function shareTargets(link: string) {
  const text = 'تعلّم مهارات تقنية مطلوبة مع معسكرات إترا 👇'
  const enc = encodeURIComponent
  return [
    { key: 'whatsapp', label: 'واتساب', href: `https://wa.me/?text=${enc(`${text}\n${link}`)}` },
    { key: 'x', label: 'X', href: `https://twitter.com/intent/tweet?text=${enc(text)}&url=${enc(link)}` },
    { key: 'telegram', label: 'تيليجرام', href: `https://t.me/share/url?url=${enc(link)}&text=${enc(text)}` },
    { key: 'linkedin', label: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(link)}` },
  ]
}
