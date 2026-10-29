import {
  GUIDANCE_ENTITLEMENTS,
  GUIDANCE_ENTITLEMENT_KEYS,
  GUIDANCE_ENROLLMENT_STATUS_LABELS,
  GUIDANCE_TRACK_FAMILIES,
  GUIDANCE_TRACK_FAMILY_LABELS,
  isEntitlementAvailable,
  type GuidanceDomainPrice,
  type GuidanceEnrollmentStatus,
  type GuidanceEntitlementKey,
  type GuidancePackageTier,
  type GuidanceTrackFamily,
} from '@etra/validators'

/**
 * الباقات والاشتراك في الواجهة — أنواع ردود الخادم ودوال عرض بلا حالة.
 * المزايا المعروضة يقرّرها الخادم (المفعّل وحده، AC-16)؛ هنا الصياغة فقط.
 */

export type SeatState = 'UNLIMITED' | 'OPEN' | 'FULL'
export type GuidanceBillingModel = 'MONTHLY' | 'LEGACY_FIXED_TERM'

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
  /** السعر الأساسي — والسعر الفعلي لكل مسار في `trackPrices` بحسب مجاله. */
  price: number
  priceFrom: number
  trackPrices: Record<string, number>
  trackOffers?: Record<string, { price: number; entitlements: DisplayEntitlement[]; requiresLabPolicyAcceptance: boolean }>
  currency: string
  durationWeeks: number
  billingModel?: GuidanceBillingModel
  creditRolloverPolicy?: 'EXPIRE_UNUSED' | 'CARRY_OVER' | null
  summary: string
  outcome: string
  entitlements: DisplayEntitlement[]
  requiresLabPolicyAcceptance?: boolean
}

export type PlanTrack = { id: string; slug: string; title: string; family: GuidanceTrackFamily; seats: SeatState }
export type LabPolicy = { version: string; title: string; paragraphs: readonly string[] }
export type PlansView = { packages: PlanPackage[]; tracks: PlanTrack[]; labPolicy?: LabPolicy }
export type CheckoutResult = { enrollmentId: string; paymentId: string; paymentUrl: string }

export function planRequiresLabPolicy(pkg: Pick<PlanPackage, 'entitlements' | 'requiresLabPolicyAcceptance'>): boolean {
  return pkg.requiresLabPolicyAcceptance === true || pkg.entitlements.some((e) => e.key === 'labs.workspace_access' && e.value === 1)
}

/** الإقرار خاص بعرض ومسار ونسخة؛ لا ينتقل إلى اختيار آخر. */
export function labPolicyConsentKey(packageId: string, trackId: string, version: string): string {
  return `${packageId}:${trackId}:${version}`
}

export type MyEnrollment = {
  accessOrigin?: string
  mentor?: { fullName: string } | null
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
  price: number
  durationWeeks: number
  billingModel?: GuidanceBillingModel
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
  domainPrices: GuidanceDomainPrice[]
  perTrackPrices?: { trackId: string; price: number }[]
  perTrackOffers?: { trackId: string; price?: number; entitlements?: { key: GuidanceEntitlementKey; value: number }[] }[]
  billingModel?: GuidanceBillingModel
  creditRolloverPolicy?: 'EXPIRE_UNUSED' | 'CARRY_OVER' | null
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
  accessOrigin?: string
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

/** الاشتراك الشهري لا يحدد مدة إنهاء المسار التعليمي. */
export function billingLabel(value: { billingModel?: GuidanceBillingModel; durationWeeks: number }): string {
  return value.billingModel === 'MONTHLY' ? 'شهرياً' : weeksLabel(value.durationWeeks)
}

export type GuidanceBillingView = {
  billingModel: GuidanceBillingModel | 'TRIAL'
  accessOrigin?: string
  startsAt?: string | null
  endsAt?: string | null
  awaitingActivation?: boolean
  subscription: null | {
    status: 'ACTIVE' | 'FROZEN' | 'EXPIRED' | 'CANCELLED'
    price: number
    currency: string
    endsAt: string | null
    graceEndsAt: string | null
    creditRolloverPolicy?: 'EXPIRE_UNUSED' | 'CARRY_OVER' | null
  }
  capabilities: { automaticRenewal: false; manualRenewal: boolean }
  access: { state: 'ACTIVE' | 'GRACE' | 'LOCKED' | 'FROZEN'; content: boolean; services: boolean }
  labPolicy?: LabPolicy
  requiresLabPolicyAcceptance?: boolean
  entitlements?: DisplayEntitlement[]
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

/**
 * سعر الباقة كما يُعرض: لمسار مختار سعرُ مجاله، وقبل الاختيار «يبدأ من» إن
 * اختلفت الأسعار بين المجالات.
 */
export function planPrice(pkg: Pick<PlanPackage, 'price' | 'priceFrom' | 'trackPrices'>, trackId?: string): { amount: number; from: boolean } {
  const forTrack = trackId ? pkg.trackPrices[trackId] : undefined
  if (forTrack !== undefined) return { amount: forTrack, from: false }
  const values = Object.values(pkg.trackPrices)
  const varies = values.some((v) => v !== values[0])
  return { amount: values.length > 0 ? pkg.priceFrom : pkg.price, from: varies }
}

/** صفّ محرّر سعر المجال: فارغ = السعر الأساسي. */
export type DomainPriceRow = { family: GuidanceTrackFamily; label: string; value: string }

export function domainPriceRows(current: GuidanceDomainPrice[]): DomainPriceRow[] {
  const prices = new Map(current.map((d) => [d.family, d.price]))
  return GUIDANCE_TRACK_FAMILIES.map((family) => ({
    family,
    label: GUIDANCE_TRACK_FAMILY_LABELS[family],
    value: prices.has(family) ? String(prices.get(family)) : '',
  }))
}

/** ما يُرسل للخادم: المجالات ذات السعر وحدها (والرقم كما كُتب ليرفض الخادم غير الصالح). */
export function domainPricePayload(rows: DomainPriceRow[]): { family: GuidanceTrackFamily; price: number }[] {
  return rows
    .filter((r) => r.value.trim() !== '')
    .map((r) => ({ family: r.family, price: Number(r.value) }))
}

export function seatLabel(seats: SeatState): string {
  return seats === 'FULL' ? 'المقاعد مكتملة — قائمة انتظار' : 'مقاعد متاحة'
}

export function enrollmentStatusLabel(status: GuidanceEnrollmentStatus): string {
  return GUIDANCE_ENROLLMENT_STATUS_LABELS[status]
}

/** ما يعنيه الوضع للطالب — بلا وعد بموعد لا يعرفه الخادم (AC-03). */
export function enrollmentStatusNote(e: Pick<MyEnrollment, 'status' | 'cancelReason' | 'accessOrigin'>): string {
  switch (e.status) {
    case 'PENDING_PAYMENT':
      return 'لم يكتمل الدفع بعد. المقعد محجوز لك مدة قصيرة، ثم يعود متاحاً لغيرك.'
    case 'PENDING_MATCH':
      if (e.accessOrigin === 'INTERNAL_GRANT') return 'منحتك الإدارة وصولًا تجريبيًا بالمدة المحددة. نعيّن لك مرشدًا؛ لا توجد دفعة مالية لهذا الوصول.'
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
