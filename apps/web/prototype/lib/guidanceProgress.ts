import {
  GUIDANCE_CRITICAL_MIN_LEVEL,
  type GuidanceAppealStatus,
  type GuidanceEnrollmentStatus,
  type GuidanceEvidenceType,
  type GuidanceMilestoneStatus,
} from '@etra/validators'

/**
 * مراحل الخطة في الواجهة — أنواع ردود الخادم وحسابات العرض بلا حالة. فتح المرحلة
 * التالية ودليل المهارة وحدّ النجاح كلها يقرّرها الخادم؛ ما هنا يُري المرشد
 * النتيجة قبل الحفظ كي لا يُفاجأ بالرفض.
 */

export type MilestoneRow = {
  progressId: string
  milestoneId: string
  position: number
  status: GuidanceMilestoneStatus
  attemptsUsed: number
  attemptsAllowed: number
  title: string
  estimatedHours: number
  isRequired: boolean
  targetWeek: number | null
  note: string | null
  passedAt: string | null
}

export type SkillRow = {
  skillId: string
  name: string
  targetLevel: number
  /** `null` = «غير مقاس» — لا صفر. */
  level: number | null
  evidence: { level: number; milestoneTitle: string; submissionId: string; createdAt: string }[]
}

export type ProgressOverview = {
  enrollmentId: string
  status: GuidanceEnrollmentStatus
  startsAt: string | null
  endsAt: string | null
  trackTitle: string
  milestones: MilestoneRow[]
  skills: SkillRow[]
  passed: number
  hasMentor?: boolean
  student?: { fullName: string }
}

export type AppealView = {
  id: string
  status: GuidanceAppealStatus
  reason: string
  resolution: string | null
  createdAt: string
  resolvedAt: string | null
}

export type ScoreRow = { id: string; title: string; weight: number; isCritical: boolean; level: number; note?: string }

export type MilestoneReview = {
  id: string
  decision: 'PASSED' | 'CHANGES_REQUESTED'
  scorePercent: number | null
  criticalMet: boolean | null
  scores: ScoreRow[]
  feedback: string
  internalNotes?: string | null
  dueAt: string | null
  createdAt: string
  appeal: AppealView | null
}

export type MilestoneSubmission = {
  id: string
  attempt: number
  evidence: { type: GuidanceEvidenceType; url: string; commitSha?: string; note?: string }[]
  note: string | null
  status: 'SUBMITTED' | 'REVIEWED'
  submittedAt: string
  reviewDueAt?: string | null
  review: MilestoneReview | null
}

export type Criterion = { id: string; title: string; description: string | null; weight: number; isCritical: boolean }

export type MilestoneContent = {
  title: string
  problem: string
  expectedOutput: string
  concept: string | null
  demo: string | null
  practice: string | null
  acceptanceCriteria: string
  mentorInsight: string | null
  estimatedHours: number
  evidenceTypes: GuidanceEvidenceType[]
  resources: { title: string; url: string }[]
  challenges: { title: string; prompt: string }[]
  rubric: { passingScore: number; criteria: Criterion[] } | null
}

export type StudentMilestone = {
  enrollmentId: string
  inPlan: boolean
  progress: MilestoneRow
  /** `null` والمرحلة مقفلة — محتواها يُفتح بترتيب الخطة. */
  content: MilestoneContent | null
  submissions: MilestoneSubmission[]
  actions: { live: boolean; canStart: boolean; canSubmit: boolean; attemptsLeft: number; appealOpen: boolean; canAppeal: boolean }
}

export type ReviewSubmission = {
  enrollmentId: string
  enrollmentStatus: GuidanceEnrollmentStatus
  submissionId: string
  student: { fullName: string; email: string }
  trackTitle: string
  progress: MilestoneRow
  content: MilestoneContent
  submissions: MilestoneSubmission[]
}

export type QueueItem = {
  submissionId: string
  kind: 'BASELINE' | 'MILESTONE' | 'PROJECT_DESIGN' | 'PROJECT'
  enrollmentId: string
  student: { fullName: string }
  trackTitle: string
  title: string
  attempt: number
  submittedAt: string
  reviewDueAt?: string | null
  underReview: boolean
}

export type AdminAppeal = {
  id: string
  status: GuidanceAppealStatus
  reason: string
  resolution: string | null
  createdAt: string
  student: { fullName: string }
  mentor: { fullName: string }
  trackTitle: string
  milestoneTitle: string
  review: { feedback: string; scorePercent: number | null; criticalMet: boolean | null; scores: ScoreRow[] }
  evidence: MilestoneSubmission['evidence']
}

const ar = (n: number) => n.toLocaleString('ar-SA')

export const MILESTONE_TONE: Record<GuidanceMilestoneStatus, 'gray' | 'info' | 'brand' | 'warning' | 'success'> = {
  LOCKED: 'gray',
  AVAILABLE: 'info',
  IN_PROGRESS: 'brand',
  SUBMITTED: 'info',
  UNDER_REVIEW: 'info',
  CHANGES_REQUESTED: 'warning',
  PASSED: 'success',
}

export const APPEAL_TONE: Record<GuidanceAppealStatus, 'warning' | 'gray' | 'success'> = {
  OPEN: 'warning',
  UPHELD: 'gray',
  OVERTURNED: 'success',
}

/** المرحلة التي ينتظر عندها الطالب الآن — أول غير مجتازة وغير مقفلة. */
export function currentMilestone(rows: MilestoneRow[]): MilestoneRow | null {
  return rows.find((r) => r.status !== 'PASSED' && r.status !== 'LOCKED') ?? null
}

export function progressPercent(rows: MilestoneRow[]): number {
  if (rows.length === 0) return 0
  return Math.round((rows.filter((r) => r.status === 'PASSED').length / rows.length) * 100)
}

/** ما على الطالب فعله الآن في هذه المرحلة — سطر واحد واضح. */
export function nextStepText(row: MilestoneRow): string {
  const left = Math.max(0, row.attemptsAllowed - row.attemptsUsed)
  switch (row.status) {
    case 'LOCKED':
      return 'تُفتح بعد اجتياز ما قبلها في خطتك.'
    case 'AVAILABLE':
      return 'متاحة — ابدأها حين تكون مستعداً.'
    case 'IN_PROGRESS':
      return 'تعمل عليها الآن — سلّم دليلك حين يكتمل.'
    case 'SUBMITTED':
      return 'سُلّمت وتنتظر مراجعة مرشدك.'
    case 'UNDER_REVIEW':
      return 'يراجعها مرشدك الآن.'
    case 'CHANGES_REQUESTED':
      return left > 0
        ? `مطلوب تعديل — راجع ملاحظة مرشدك وأعد التسليم. المحاولات المتبقية: ${ar(left)}.`
        : 'مطلوب تعديل، واستُنفدت المحاولات — يحدّد مرشدك معك الخطوة التالية.'
    case 'PASSED':
      return 'اجتزتها.'
  }
}

export function attemptsText(row: Pick<MilestoneRow, 'attemptsUsed' | 'attemptsAllowed'>): string {
  return `المحاولات: ${ar(row.attemptsUsed)} من ${ar(row.attemptsAllowed)}`
}

/** «غير مقاس» حالة مستقلة لا صفر (§07). */
export function skillLevelText(level: number | null, targetLevel: number): string {
  return level === null ? `غير مقاس — المستهدف ${ar(targetLevel)}` : `${ar(level)} من ${ar(targetLevel)} المستهدف`
}

// ─────────────────────────────── تقييم المرشد ───────────────────────────────

/** درجات المعايير كما اختارها المرشد؛ غير المختار غائب. */
export type LevelChoice = Record<string, number | undefined>

export function scorePayload(criteria: Criterion[], levels: LevelChoice) {
  return criteria.filter((c) => levels[c.id] !== undefined).map((c) => ({ criterionId: c.id, level: levels[c.id]! }))
}

/** النتيجة كما سيحسبها الخادم (الدرجة × ٢٥ موزونة) — تُعرض قبل الحفظ. */
export function scorePreview(criteria: Criterion[], levels: LevelChoice) {
  const complete = criteria.every((c) => levels[c.id] !== undefined)
  if (criteria.length === 0) return { complete: true, scorePercent: null as number | null, criticalMet: null as boolean | null }
  if (!complete) return { complete, scorePercent: null as number | null, criticalMet: null as boolean | null }
  const total = criteria.reduce((sum, c) => sum + c.weight, 0) || 1
  const scorePercent = Math.round(criteria.reduce((sum, c) => sum + c.weight * levels[c.id]! * 25, 0) / total)
  const criticalMet = criteria.every((c) => !c.isCritical || levels[c.id]! >= GUIDANCE_CRITICAL_MIN_LEVEL)
  return { complete, scorePercent, criticalMet }
}

/** لماذا لا يُجاز التسليم بهذه الدرجات — أو `null` إن جاز. المرشد لا يُجيز ما لا يجيزه معيار المسار. */
export function passBlock(preview: ReturnType<typeof scorePreview>, passingScore: number | null): string | null {
  if (!preview.complete) return 'قيّم كل المعايير أولاً.'
  if (preview.scorePercent === null || passingScore === null) return null
  if (preview.criticalMet === false) return 'معيار حرج غير مستوفى — لا تُجاز المرحلة قبل استيفائه.'
  if (preview.scorePercent < passingScore) return `الدرجة ${ar(preview.scorePercent)}٪ دون حدّ النجاح ${ar(passingScore)}٪.`
  return null
}

/** موعد إعادة التسليم المتفق عليه: نهاية اليوم المختار بتوقيت الرياض. */
export function dueAtIso(date: string): string | undefined {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T23:59:00+03:00` : undefined
}

/** المحاولة الإضافية للمرشد: بعد طلب تعديل واستنفاد المحاولات وحده. */
export function needsRemedial(row: MilestoneRow): boolean {
  return row.status === 'CHANGES_REQUESTED' && row.attemptsUsed >= row.attemptsAllowed
}
