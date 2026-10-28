import type {
  GuidanceEnrollmentStatus,
  GuidanceMentorStatus,
  GuidanceRiskIntervention,
  GuidanceRiskSeverity,
  GuidanceRiskStatus,
  GuidanceRiskType,
} from '@etra/validators'

/**
 * تنبيهات التعثّر ولوحة الإدارة في الواجهة (§33–§34) — أنواع ردود الخادم ونصوص العرض.
 * الاكتشاف والدرجة والترتيب يقرّرها الخادم؛ هنا تُعرض للفريق وحده — الطالب لا يرى شيئاً منها.
 */

export type RiskFlag = {
  id: string
  enrollmentId: string
  type: GuidanceRiskType
  severity: GuidanceRiskSeverity
  status: GuidanceRiskStatus
  reason: string
  evidence: { label: string; value: string }[]
  followUpAt: string
  followUpNote: string | null
  followUpDue: boolean
  intervention: GuidanceRiskIntervention | null
  resolutionNote: string | null
  resolvedAt: string | null
  resolvedBy: { fullName: string } | null
  createdAt: string
  student: { fullName: string }
  trackTitle: string
  mentor: { fullName: string } | null
}

export const SEVERITY_TONE: Record<GuidanceRiskSeverity, 'warning' | 'error'> = { ATTENTION: 'warning', HIGH: 'error' }

/** مالك الإجراء: مرشد الاشتراك المعيَّن، والمشرف إن لم يُعيَّن. */
export const ownerName = (flag: Pick<RiskFlag, 'mentor'>) => flag.mentor?.fullName ?? 'المشرف'

/** أول يوم يُقبل موعداً للمتابعة: الغد بتوقيت الرياض — `YYYY-MM-DD` لحقل التاريخ. */
export function minFollowUpDay(now: Date = new Date()): string {
  return new Date(now.getTime() + 3 * 3_600_000 + 86_400_000).toISOString().slice(0, 10)
}

/** التنبيهات كما تُعرض: المفتوحة أولاً بترتيب الخادم، ثم المغلقة. */
export function splitFlags<T extends Pick<RiskFlag, 'status'>>(flags: T[]): { open: T[]; resolved: T[] } {
  return { open: flags.filter((f) => f.status === 'OPEN'), resolved: flags.filter((f) => f.status === 'RESOLVED') }
}

// ─────────────────────────────── لوحة الإدارة ───────────────────────────────

export type SeatState = 'UNLIMITED' | 'OPEN' | 'FULL'
export type LoadState = 'FREE' | 'NEAR' | 'FULL'

export type GuidanceOverview = {
  generatedAt: string
  windowDays: number
  enrollments: { status: GuidanceEnrollmentStatus; count: number }[]
  attention: { awaitingMatch: number; openAppeals: number; pendingReviews: number; oldestReviewHours: number | null }
  capacity: {
    tracks: { id: string; title: string; capacity: number | null; used: number; waiting: number; seats: SeatState }[]
    mentors: {
      id: string
      fullName: string
      status: GuidanceMentorStatus
      load: number
      maxActive: number
      state: LoadState
      pendingReviews: number
      openQuestions: number
      openRisks: number
    }[]
    mentorLoad: number
    mentorMax: number
  }
  risk: { open: number; high: number; followUpDue: number; byType: { type: GuidanceRiskType; count: number }[] }
  sla: { waiting: number; near: number; overdue: number; answered: number; withinSlaPercent: number | null }
  service: {
    sessions: { completed: number; minutes: number; studentNoShows: number; mentorNoShows: number }
    reviews: number
    replies: number
    certificates: number
    sales: { count: number; revenue: number }
  }
  cost: { sessionHourRate: number | null; sessions: number | null }
}

const ar = (n: number) => n.toLocaleString('ar-SA')

export const SEAT_LABEL: Record<SeatState, string> = { UNLIMITED: 'بلا حدّ', OPEN: 'متاح', FULL: 'ممتلئ' }
export const SEAT_TONE: Record<SeatState, 'gray' | 'success' | 'error'> = { UNLIMITED: 'gray', OPEN: 'success', FULL: 'error' }
export const LOAD_LABEL: Record<LoadState, string> = { FREE: 'له سعة', NEAR: 'قريب من سعته', FULL: 'ممتلئ' }
export const LOAD_TONE: Record<LoadState, 'success' | 'warning' | 'error'> = { FREE: 'success', NEAR: 'warning', FULL: 'error' }

/** «٣ من ٥» أو «٣ (بلا حدّ)». */
export function seatsText(track: { capacity: number | null; used: number }): string {
  return track.capacity === null ? `${ar(track.used)} — بلا حدّ` : `${ar(track.used)} من ${ar(track.capacity)}`
}

/** دقائق الجلسات ساعاتٍ بكسر واحد. */
export function hoursText(minutes: number): string {
  const hours = Math.round((minutes / 60) * 10) / 10
  return `${ar(hours)} ساعة`
}

export const money = (amount: number) => `${amount.toLocaleString('ar-SA', { maximumFractionDigits: 2 })} ريال`

/** الالتزام بمهلة الردّ — «غير مقاس» بلا إجابات، لا ١٠٠٪. */
export function slaRateText(sla: Pick<GuidanceOverview['sla'], 'answered' | 'withinSlaPercent'>): string {
  if (sla.withinSlaPercent === null) return 'غير مقاس — لا إجابات في المدة'
  return `${ar(sla.withinSlaPercent)}٪ من ${ar(sla.answered)} سؤالاً أُجيب`
}

/** تكلفة الجلسات التقديرية بأساسها، أو أنّ الأساس غير محدّد. */
export function costText(cost: GuidanceOverview['cost']): string {
  if (cost.sessionHourRate === null || cost.sessions === null) return 'غير محدّدة — حدّد تكلفة ساعة الجلسة في إعدادات الإرشاد.'
  return `${money(cost.sessions)} تقديراً (${money(cost.sessionHourRate)} لساعة الجلسة). لا يشمل وقت المراجعة والردود.`
}

/** أقدم تسليم ينتظر المراجعة. */
export function oldestReviewText(hours: number | null): string {
  if (hours === null) return 'لا تسليم ينتظر'
  if (hours < 1) return 'أقدمها منذ أقل من ساعة'
  if (hours < 48) return `أقدمها منذ ${ar(hours)} ساعة`
  const days = Math.floor(hours / 24)
  return `أقدمها منذ ${days === 2 ? 'يومين' : days <= 10 ? `${ar(days)} أيام` : `${ar(days)} يوماً`}`
}
