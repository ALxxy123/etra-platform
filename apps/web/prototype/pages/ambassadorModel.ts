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

const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000

/** بداية الشهر التالي (نهاية `period`) بتوقيت الرياض. */
function periodEnd(period: string): Date {
  const [year, month] = period.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(year, month, 1) - RIYADH_OFFSET_MS)
}

/** الأيام الباقية على نهاية شهر العمولة — ٠ في يومه الأخير بعد انتهائه. */
export function daysLeftInPeriod(period: string, now: Date = new Date()): number {
  if (!/^\d{4}-\d{2}$/.test(period)) return 0
  return Math.max(0, Math.ceil((periodEnd(period).getTime() - now.getTime()) / 86_400_000))
}

/** `YYYY-MM` قبل `period` بعدد `back` من الأشهر. */
export function shiftPeriod(period: string, back: number): string {
  const [year, month] = period.split('-').map(Number) as [number, number]
  const date = new Date(Date.UTC(year, month - 1 - back, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

/**
 * عمليات آخر `months` أشهر (المحتسبة وحدها)، الأقدم أولاً — لرسم الأداء.
 * الشهر الجاري يأخذ عدّه من اللوحة لا من القائمة: القائمة مسقوفة بـ٢٠٠.
 */
export function monthlySeries(
  sales: Array<{ period: string; status: string }>,
  currentPeriod: string,
  currentCount: number,
  months = 6,
): Array<{ period: string; label: string; sales: number }> {
  const counts = new Map<string, number>()
  for (const sale of sales) {
    if (sale.status !== 'ACTIVE') continue
    counts.set(sale.period, (counts.get(sale.period) ?? 0) + 1)
  }
  return Array.from({ length: months }, (_, i) => {
    const period = shiftPeriod(currentPeriod, months - 1 - i)
    const [year, month] = period.split('-').map(Number) as [number, number]
    return {
      period,
      label: new Intl.DateTimeFormat('ar-SA', { month: 'short', calendar: 'gregory', timeZone: 'UTC' }).format(
        new Date(Date.UTC(year, month - 1, 15)),
      ),
      sales: period === currentPeriod ? currentCount : counts.get(period) ?? 0,
    }
  })
}

export type OnboardingStep = { key: string; label: string; done: boolean }

/** خطوات البداية — تختفي اللوحة حين تكتمل كلها. */
export function onboardingSteps(dashboard: AmbassadorDashboard): OnboardingStep[] {
  const firstTier = Math.min(...dashboard.tiers.map((t) => t.minSales).filter((n) => n > 0), Infinity)
  return [
    { key: 'bank', label: 'أضف حسابك البنكي لاستلام العمولات', done: dashboard.bank.complete },
    { key: 'sale', label: 'حقّق أول عملية عبر رابطك', done: dashboard.totals.activeSales > 0 },
    {
      key: 'tier',
      label: Number.isFinite(firstTier)
        ? `اجمع ${firstTier.toLocaleString('ar-SA')} عمليات في شهر لتصل أول شريحة`
        : 'اصل إلى أول شريحة عمولة',
      done: dashboard.balance.earned > 0 || dashboard.currentPeriod.tierAmount > 0,
    },
    { key: 'payout', label: 'استلم أول تحويل لعمولاتك', done: dashboard.balance.paid > 0 },
  ]
}

/** رسائل جاهزة للنسخ — بلا وعود بخصم أو مزايا غير معلنة. */
export function shareMessages(link: string): Array<{ key: string; title: string; text: string }> {
  return [
    {
      key: 'short',
      title: 'رسالة قصيرة',
      text: `تبي تتعلّم مهارة تقنية مطلوبة بطريقة عملية؟ جرّب معسكرات إترا 👇\n${link}`,
    },
    {
      key: 'story',
      title: 'تجربة شخصية',
      text: `من أكثر الأشياء اللي ساعدتني أطوّر نفسي تقنياً: معسكرات عملية بمرشدين ومشاريع حقيقية. إذا ودك تبدأ، هذا رابط إترا:\n${link}`,
    },
    {
      key: 'community',
      title: 'لمجتمع أو قروب',
      text: `للي يسألون من وين يبدأون في التقنية: إترا فيها معسكرات مباشرة ومسجّلة مع شهادة إتمام. التفاصيل والمواعيد هنا:\n${link}`,
    },
  ]
}

/** شهر العمولة الجاري `YYYY-MM` بتوقيت الرياض. */
export function currentRiyadhPeriod(now: Date = new Date()): string {
  const local = new Date(now.getTime() + RIYADH_OFFSET_MS)
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}`
}

/** مطابقة بحث عربية/لاتينية بلا حساسية لحالة الأحرف. */
export function matchesQuery(query: string, ...fields: Array<string | null | undefined>): boolean {
  const q = query.trim().toLocaleLowerCase('ar')
  if (!q) return true
  return fields.some((field) => (field ?? '').toLocaleLowerCase('ar').includes(q))
}
