import {
  GUIDANCE_ENTITLEMENTS,
  GUIDANCE_ENTITLEMENT_KEYS,
  GUIDANCE_ENROLLMENT_STATUS_LABELS,
  isEntitlementAvailable,
  type GuidanceEnrollmentStatus,
  type GuidanceEntitlementKey,
  type GuidancePackageTier,
} from '@etra/validators'

/**
 * الباقات والاشتراك في الواجهة — أنواع ردود الخادم ودوال عرض بلا حالة.
 * المزايا المعروضة يقرّرها الخادم (المفعّل وحده، AC-16)؛ هنا الصياغة فقط.
 */

export type SeatState = 'UNLIMITED' | 'OPEN' | 'FULL'

export type DisplayEntitlement = {
  key: GuidanceEntitlementKey
  label: string
  kind: 'counter' | 'limit' | 'flag'
  value: number
  unit: string | null
}

export type PlanPackage = {
  id: string
  slug: string
  name: string
  tier: GuidancePackageTier
  description: string | null
  price: number
  currency: string
  durationWeeks: number
  summary: string
  outcome: string
  entitlements: DisplayEntitlement[]
}

export type PlanTrack = { id: string; slug: string; title: string; seats: SeatState }
export type PlansView = { packages: PlanPackage[]; tracks: PlanTrack[] }
export type CheckoutResult = { enrollmentId: string; paymentId: string; paymentUrl: string }

export type MyEnrollment = {
  id: string
  status: GuidanceEnrollmentStatus
  createdAt: string
  paidAt: string | null
  startsAt: string | null
  endsAt: string | null
  holdExpiresAt: string | null
  cancelReason: string | null
  track: { id: string; slug: string; title: string }
  package: { id: string; name: string; tier: GuidancePackageTier }
  durationWeeks: number
  entitlements: DisplayEntitlement[]
  balances: { key: string; label: string; granted: number; reserved: number; consumed: number; available: number }[]
  payment: { paymentId: string; status: 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED' } | null
}

export type WaitlistEntry = {
  id: string
  status: 'WAITING' | 'NOTIFIED' | 'CANCELLED' | 'CONVERTED'
  createdAt: string
  notifiedAt: string | null
  track: { id: string; slug: string; title: string }
  packageId: string | null
}

export type MyGuidance = { enrollments: MyEnrollment[]; waitlist: WaitlistEntry[] }

export type AdminPackageVersion = {
  id: string
  packageId: string
  version: number
  status: 'DRAFT' | 'PUBLISHED' | 'RETIRED'
  price: number
  currency: string
  durationWeeks: number
  summary: string
  outcome: string
  entitlements: { key: GuidanceEntitlementKey; value: number }[]
  publishedAt: string | null
  issues: string[]
}

export type AdminPackage = {
  id: string
  slug: string
  name: string
  tier: GuidancePackageTier
  description: string | null
  sortOrder: number
  archivedAt: string | null
  versions: AdminPackageVersion[]
}

export type CapacityRow = {
  id: string
  slug: string
  title: string
  capacity: number | null
  used: number
  waiting: number
  seats: SeatState
}

export type AdminEnrollmentRow = {
  id: string
  status: GuidanceEnrollmentStatus
  createdAt: string
  paidAt: string | null
  student: { id: string; fullName: string; email: string }
  track: { title: string }
  package: { name: string; tier: GuidancePackageTier }
  price: number
}

const ar = (n: number) => n.toLocaleString('ar-SA')

/** «أسبوع واحد»، «أسبوعان»، «٤ أسابيع»، «١٢ أسبوعاً». */
export function weeksLabel(weeks: number): string {
  if (weeks === 1) return 'أسبوع واحد'
  if (weeks === 2) return 'أسبوعان'
  if (weeks >= 3 && weeks <= 10) return `${ar(weeks)} أسابيع`
  return `${ar(weeks)} أسبوعاً`
}

/** سطر الميزة كما يقرؤه المشتري: «جلسات إرشاد مباشرة: ٤»، «مدة الجلسة: ٣٠ دقيقة». */
export function entitlementLine(e: DisplayEntitlement): string {
  if (e.kind === 'flag') return e.label
  if (e.kind === 'limit') return `${e.label}: ${ar(e.value)}${e.unit ? ` ${e.unit}` : ''}`
  return `${e.label}: ${ar(e.value)}`
}

export function priceLabel(price: number): string {
  return price.toLocaleString('ar-SA', { maximumFractionDigits: 2 })
}

export function seatLabel(seats: SeatState): string {
  return seats === 'FULL' ? 'المقاعد مكتملة — قائمة انتظار' : 'مقاعد متاحة'
}

export function enrollmentStatusLabel(status: GuidanceEnrollmentStatus): string {
  return GUIDANCE_ENROLLMENT_STATUS_LABELS[status]
}

/** ما يعنيه الوضع للطالب — بلا وعد بموعد لا يعرفه الخادم (AC-03). */
export function enrollmentStatusNote(e: Pick<MyEnrollment, 'status' | 'cancelReason'>): string {
  switch (e.status) {
    case 'PENDING_PAYMENT':
      return 'لم يكتمل الدفع بعد. المقعد محجوز لك مدة قصيرة، ثم يعود متاحاً لغيرك.'
    case 'PENDING_MATCH':
      return 'دفعتك مؤكدة. نعيّن لك مرشداً الآن، ولا تبدأ مدة باقتك قبل اعتماد خطتك — فلا يضيع من وقتك شيء في الانتظار.'
    case 'DIAGNOSIS':
      return 'مرحلة التشخيص: يراجع مرشدك تقريرك ويحدّد معك التحدي الأساسي قبل اعتماد الخطة.'
    case 'ACTIVE':
      return 'اشتراكك نشط.'
    case 'PAUSED':
      return 'اشتراكك موقوف مؤقتاً.'
    case 'COMPLETED':
      return 'اكتمل اشتراكك.'
    case 'EXPIRED':
      return 'انتهت مدة باقتك. تقاريرك محفوظة.'
    case 'CANCELLED':
      return e.cancelReason === 'refunded' ? 'أُلغي الاشتراك واستُرد المبلغ.' : 'أُلغي الاشتراك.'
  }
}

/** صفّ المحرّر لكل مفتاح — غير المفعّل يُعرض معطّلاً لا مخفياً، ليعرف الأدمن لماذا. */
export type EntitlementEditorRow = {
  key: GuidanceEntitlementKey
  label: string
  kind: 'counter' | 'limit' | 'flag'
  unit: string | null
  max: number
  available: boolean
  value: number
}

export function entitlementEditorRows(current: { key: string; value: number }[]): EntitlementEditorRow[] {
  const values = new Map(current.map((e) => [e.key, e.value]))
  return GUIDANCE_ENTITLEMENT_KEYS.map((key) => {
    const def = GUIDANCE_ENTITLEMENTS[key]
    return {
      key,
      label: def.label,
      kind: def.kind,
      unit: 'unit' in def ? def.unit : null,
      max: def.max,
      available: isEntitlementAvailable(key),
      value: values.get(key) ?? 0,
    }
  })
}

/** ما يُرسل للخادم: القيم الموجبة وحدها، وغير المفعّل يُرسل كما هو ليرفضه النشر برسالته. */
export function entitlementPayload(rows: EntitlementEditorRow[]): { key: GuidanceEntitlementKey; value: number }[] {
  return rows.filter((r) => r.value > 0).map((r) => ({ key: r.key, value: r.value }))
}

/** حالة صفحة العودة من البوابة بحسب حالة الدفعة. */
export function paymentOutcome(status: string | null): 'waiting' | 'paid' | 'failed' {
  if (status === 'PAID') return 'paid'
  if (status === 'FAILED' || status === 'REFUNDED') return 'failed'
  return 'waiting'
}

export function newCheckoutKey(): string {
  return globalThis.crypto.randomUUID()
}
