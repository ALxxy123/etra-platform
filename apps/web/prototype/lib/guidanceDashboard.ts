import type { GuidanceEnrollmentStatus, GuidanceMilestoneStatus, GuidancePackageTier } from '@etra/validators'

/**
 * لوحة الطالب وطابور المرشد في الواجهة (§34) — أنواع ردود الخادم وروابط كل إجراء.
 * «الإجراء التالي» وترتيب الطابور يقرّرهما الخادم؛ هنا يُعرضان ويُربطان بصفحاتهما.
 */

export type NextAction = {
  kind: 'ACT' | 'WAIT' | 'DONE'
  title: string
  detail: string
  page: 'sessions' | 'plan' | 'milestone' | 'milestones' | 'project' | 'report' | 'plans' | 'inquiries'
  milestoneId?: string
  inquiryId?: string
}

type Balance = { granted: number; available: number } | null

export type StudentDashboard = {
  enrollmentId: string
  status: GuidanceEnrollmentStatus
  trackTitle: string
  package: { name: string; tier: GuidancePackageTier }
  mentor: string | null
  next: NextAction
  current: { milestoneId: string; title: string; status: GuidanceMilestoneStatus } | null
  progress: { passed: number; total: number }
  session: { id: string; startAt: string; endAt: string; purpose: string; meetingUrl: string | null } | null
  feedback: { reviewId: string; decision: string; createdAt: string; kind: string; title: string; milestoneId: string | null }[]
  duration: { startsAt: string | null; endsAt: string | null; daysLeft: number | null }
  balances: { sessions: Balance; cycles: Balance }
  skills: { measured: number; total: number }
}

export type MentorTask = {
  type: 'QUESTION' | 'RISK' | 'REVIEW' | 'OUTCOME' | 'PLAN' | 'REMEDIAL' | 'ASSIGN_PROJECT' | 'DEFENSE' | 'FINAL'
  title: string
  since: string
  page: 'journey' | 'review' | 'project' | 'completion' | 'sessions' | 'inquiry' | 'risk'
  submissionId?: string
  inquiryId?: string
  riskFlagId?: string
  /** لأسئلة الطالب: ما بقي من مهلة الردّ بدقائق العمل. */
  remainingMinutes?: number
  urgent?: boolean
  enrollmentId: string
  student: { fullName: string }
  trackTitle: string
  waitingHours: number
}

export type MentorDashboard = {
  workload: { students: number; pendingReviews: number; openQuestions: number; openRisks: number; tasks: number; sessionsToday: number }
  tasks: MentorTask[]
  sessionsToday: { id: string; enrollmentId: string; student: { fullName: string }; startAt: string; endAt: string; purpose: string }[]
}

const ar = (n: number) => n.toLocaleString('ar-SA')

/** صفحة الإجراء التالي للطالب. */
export function nextActionLink(enrollmentId: string, next: Pick<NextAction, 'page' | 'milestoneId' | 'inquiryId'>): string {
  const base = `/student/guidance/${encodeURIComponent(enrollmentId)}`
  switch (next.page) {
    case 'sessions':
      return base
    case 'milestone':
      return next.milestoneId ? `${base}/milestones/${encodeURIComponent(next.milestoneId)}` : `${base}/milestones`
    case 'inquiries':
      return next.inquiryId ? `${base}/inquiries/${encodeURIComponent(next.inquiryId)}` : `${base}/inquiries`
    case 'plans':
      return '/guidance/plans'
    default:
      return `${base}/${next.page}`
  }
}

/** نصّ زر الإجراء التالي: فعلٌ حين على الطالب خطوة، وإلا «افتح» للمتابعة. */
export function nextActionButton(next: Pick<NextAction, 'kind' | 'page'>): string {
  if (next.kind === 'ACT') return 'ابدأ الآن'
  return next.page === 'report' ? 'افتح تقريري' : 'افتح'
}

/** صفحة بند من طابور المرشد. */
export function mentorTaskLink(task: Pick<MentorTask, 'page' | 'enrollmentId' | 'submissionId' | 'inquiryId'>): string {
  const student = `/mentor/guidance/students/${encodeURIComponent(task.enrollmentId)}`
  switch (task.page) {
    case 'review':
      return task.submissionId ? `/mentor/guidance/reviews/${encodeURIComponent(task.submissionId)}` : '/mentor/guidance/reviews'
    case 'inquiry':
      return task.inquiryId ? `/mentor/guidance/inquiries/${encodeURIComponent(task.inquiryId)}` : '/mentor/guidance/inquiries'
    case 'sessions':
      return '/mentor/guidance/sessions'
    case 'risk':
      return '/mentor/guidance/risk'
    case 'journey':
      return student
    default:
      return `${student}/${task.page}`
  }
}

/** مدة الانتظار كما يقرؤها المرشد: ساعات ثم أيام. */
export function waitingText(hours: number): string {
  if (hours < 1) return 'منذ أقل من ساعة'
  if (hours < 24) return `ينتظر منذ ${ar(hours)} ساعة`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'ينتظر منذ يوم' : days === 2 ? 'ينتظر منذ يومين' : `ينتظر منذ ${ar(days)} أيام`
}

/** المتبقي من مدة الباقة. */
export function daysLeftText(duration: Pick<StudentDashboard['duration'], 'daysLeft' | 'endsAt'>): string {
  if (duration.daysLeft === null) return 'لم تبدأ مدة باقتك — تبدأ يوم تعتمد خطتك.'
  if (duration.daysLeft === 0) return 'انتهت مدة باقتك.'
  if (duration.daysLeft === 1) return 'بقي يوم واحد من مدة باقتك.'
  if (duration.daysLeft === 2) return 'بقي يومان من مدة باقتك.'
  return `بقي ${ar(duration.daysLeft)} ${duration.daysLeft <= 10 ? 'أيام' : 'يوماً'} من مدة باقتك.`
}

export const TASK_LABEL: Record<MentorTask['type'], string> = {
  QUESTION: 'سؤال',
  RISK: 'متابعة',
  REVIEW: 'مراجعة',
  OUTCOME: 'نتيجة جلسة',
  PLAN: 'خطة',
  REMEDIAL: 'تدخّل',
  ASSIGN_PROJECT: 'مشروع',
  DEFENSE: 'دفاع',
  FINAL: 'تقييم ختامي',
}
