/**
 * نموذج مركز تسليمات المرشد — دوال نقيّة بلا React، تُختبر وحدها.
 *
 * الحكم كلّه في الخادم (النطاق، الانتقالات، أثر الشهادة). هنا التسميات
 * وتحويل الحالة إلى نصّ، وبناء الاستعلام، وما يُعرض في نافذة التأكيد.
 */

import { formatArNumber } from './formatAr'

export type ReviewTab = 'ALL' | 'PENDING' | 'REVIEWED' | 'GRADED' | 'RETURNED'
export type SubmissionStatus = 'PENDING' | 'SUBMITTED' | 'REVIEWED' | 'GRADED' | 'RETURNED'
export type WorkKind = 'HOMEWORK' | 'PROJECT'
export type Decision = 'PASSED' | 'NOT_PASSED' | 'UNDECIDED'
export type Tone = 'brand' | 'success' | 'warning' | 'error' | 'gray' | 'info'

export const REVIEW_TABS: Array<{ key: ReviewTab; label: string; hint: string }> = [
  { key: 'PENDING', label: 'بانتظار التقييم', hint: 'تسليمات جديدة أو نسخ معدّلة لم تُقيَّم' },
  { key: 'REVIEWED', label: 'تمت المراجعة الأولية', hint: 'مراجعة أوّلية تحتاج تقييماً نهائياً' },
  { key: 'GRADED', label: 'تم التقييم النهائي', hint: 'تقييمات معتمدة يمكن تعديلها أو إعادة فتحها' },
  { key: 'RETURNED', label: 'معادة للتعديل', hint: 'بانتظار نسخة معدّلة من الطالب' },
  { key: 'ALL', label: 'جميع التسليمات', hint: 'كل ما يقع ضمن نطاقك' },
]

export type ReviewListItem = {
  id: string
  status: SubmissionStatus
  score: number | null
  certificatePassed: boolean | null
  submittedAt: string | null
  reviewedAt: string | null
  attempt: number
  version: number
  reopenedAt: string | null
  resubmitDueAt: string | null
  assignment: {
    id: string
    title: string
    kind: WorkKind
    maxScore: number
    isRequired: boolean
    dueAt: string | null
    course: { id: string; title: string }
  }
  student: { id: string; fullName: string; avatarUrl?: string | null }
  reviewedBy: { id: string; fullName: string } | null
}

export type ReviewCounts = Record<ReviewTab, number>

export type ReviewListResult = {
  items: ReviewListItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  counts: ReviewCounts
}

export const EMPTY_COUNTS: ReviewCounts = { ALL: 0, PENDING: 0, REVIEWED: 0, GRADED: 0, RETURNED: 0 }

export type ReadinessStatus = 'BLOCKED' | 'MANUAL_OK' | 'AWAITING_NAME' | 'READY' | 'ISSUED' | 'REVOKED'

export type ImpactSummary = {
  status: ReadinessStatus
  headline: string
  projectsPassed: number
  projectsTotal: number
  requiredDone: number
  requiredTotal: number
}

export type HistoryEvent = {
  id: string
  type: 'SUBMITTED' | 'RESUBMITTED' | 'REVIEWED' | 'REVIEW_UPDATED' | 'REOPENED'
  actor: { id: string; name: string | null; role: string }
  reason: string | null
  fromStatus: SubmissionStatus | null
  toStatus: SubmissionStatus
  attempt: number
  before: Snapshot | null
  after: Snapshot
  metadata: Record<string, unknown> | null
  createdAt: string
}

export type Snapshot = {
  status?: SubmissionStatus
  score?: number | null
  feedback?: string | null
  certificatePassed?: boolean | null
  content?: string | null
  fileUrl?: string | null
  attempt?: number
}

export type ReviewDetail = {
  id: string
  status: SubmissionStatus
  version: number
  attempt: number
  content: string | null
  fileUrl: string | null
  score: number | null
  feedback: string | null
  certificatePassed: boolean | null
  submittedAt: string | null
  reviewedAt: string | null
  reopenReason: string | null
  reopenInstructions: string | null
  reopenedAt: string | null
  resubmitDueAt: string | null
  assignment: ReviewListItem['assignment'] & {
    description: string | null
    requirements: string | null
    deliverables: string | null
    rubric: string | null
  }
  student: { id: string; fullName: string; avatarUrl?: string | null }
  reviewedBy: { id: string; fullName: string } | null
  history: HistoryEvent[]
  certificate: {
    status: ImpactSummary
    issued: { id: string; status: string; certificateNumber: string; issuedAt: string } | null
  } | null
}

export type ImpactPreview = {
  impact: {
    certificate: { status: string; certificateNumber: string } | null
    before: ImpactSummary
    after: ImpactSummary
  } | null
  withdrawsCertificateBasis: boolean
  certificateIssued: boolean
  blocked: 'ADMIN_ONLY' | 'ACKNOWLEDGE_REQUIRED' | null
}

export type FilterOptions = {
  courses: Array<{ id: string; title: string; assignments: Array<{ id: string; title: string; kind: WorkKind }> }>
}

export type ReviewFilters = {
  tab: ReviewTab
  q: string
  courseId: string
  assignmentId: string
  kind: '' | WorkKind
  decision: '' | Decision
  submittedFrom: string
  submittedTo: string
  reviewedFrom: string
  reviewedTo: string
  page: number
}

export const DEFAULT_FILTERS: ReviewFilters = {
  tab: 'PENDING',
  q: '',
  courseId: '',
  assignmentId: '',
  kind: '',
  decision: '',
  submittedFrom: '',
  submittedTo: '',
  reviewedFrom: '',
  reviewedTo: '',
  page: 1,
}

export const REVIEW_PAGE_SIZE = 20

/** الاستعلام كما يقبله الخادم — الحقول الفارغة لا تُرسل. */
export function buildReviewQuery(filters: ReviewFilters, pageSize = REVIEW_PAGE_SIZE): string {
  const params = new URLSearchParams()
  params.set('tab', filters.tab)
  const q = filters.q.trim()
  if (q) params.set('q', q.slice(0, 100))
  for (const key of ['courseId', 'assignmentId', 'kind', 'decision', 'submittedFrom', 'submittedTo', 'reviewedFrom', 'reviewedTo'] as const) {
    const value = filters[key]
    if (value) params.set(key, value)
  }
  params.set('page', String(Math.max(1, filters.page)))
  params.set('pageSize', String(pageSize))
  return params.toString()
}

/** عدد التصفيات النشطة غير التبويب والصفحة — لشارة «تصفية (٣)». */
export function activeFilterCount(filters: ReviewFilters): number {
  return (['q', 'courseId', 'assignmentId', 'kind', 'decision', 'submittedFrom', 'submittedTo', 'reviewedFrom', 'reviewedTo'] as const)
    .filter((key) => String(filters[key]).trim() !== '').length
}

export function statusMeta(status: SubmissionStatus): { label: string; tone: Tone } {
  switch (status) {
    case 'SUBMITTED':
      return { label: 'بانتظار التقييم', tone: 'info' }
    case 'REVIEWED':
      return { label: 'مراجعة أوّلية', tone: 'brand' }
    case 'GRADED':
      return { label: 'تقييم نهائي', tone: 'success' }
    case 'RETURNED':
      return { label: 'معاد للتعديل', tone: 'warning' }
    default:
      return { label: 'مسوّدة', tone: 'gray' }
  }
}

/** قرار الاجتياز خاص بالمشاريع؛ الواجب لا قرار له. */
export function decisionMeta(kind: WorkKind, passed: boolean | null): { label: string; tone: Tone } | null {
  if (kind !== 'PROJECT') return null
  if (passed === true) return { label: 'اجتاز', tone: 'success' }
  if (passed === false) return { label: 'يحتاج تعديل', tone: 'warning' }
  return { label: 'بلا قرار', tone: 'gray' }
}

export const READINESS_LABELS: Record<ReadinessStatus, { label: string; tone: Tone }> = {
  BLOCKED: { label: 'لم يستوفِ شروط الشهادة', tone: 'gray' },
  MANUAL_OK: { label: 'مستوفٍ للأعمال — الإصدار بقرار الإدارة', tone: 'info' },
  AWAITING_NAME: { label: 'مستحق — بانتظار تأكيد الاسم', tone: 'brand' },
  READY: { label: 'مستحق — لم تصدر بعد', tone: 'success' },
  ISSUED: { label: 'الشهادة صادرة', tone: 'success' },
  REVOKED: { label: 'الشهادة مسحوبة', tone: 'error' },
}

export type ReviewActions = { review: boolean; edit: boolean; reopen: boolean }

/** الإجراءات المتاحة على التسليم — مرآة قواعد الخادم (الحكم النهائي له). */
export function availableActions(status: SubmissionStatus): ReviewActions {
  return {
    review: status === 'SUBMITTED',
    edit: status === 'REVIEWED' || status === 'GRADED' || status === 'RETURNED',
    reopen: status === 'REVIEWED' || status === 'GRADED',
  }
}

/** الحالات المتاحة في «تعديل التقييم»: إعادة ما قُيّم للطالب تمرّ من «إعادة الفتح». */
export function editableStatuses(current: SubmissionStatus): Array<'GRADED' | 'REVIEWED' | 'RETURNED'> {
  return current === 'RETURNED' ? ['RETURNED', 'GRADED', 'REVIEWED'] : ['GRADED', 'REVIEWED']
}

/** هل يلزم سبب؟ — إتمام مراجعة أوّلية استكمالٌ لا تعديل (كما في الخادم). */
export function requiresReason(current: SubmissionStatus, next: SubmissionStatus): boolean {
  if (current === 'SUBMITTED') return false
  if (current === 'REVIEWED' && next !== 'REVIEWED') return false
  return true
}

export const EVENT_LABELS: Record<HistoryEvent['type'], string> = {
  SUBMITTED: 'سلّم الطالب',
  RESUBMITTED: 'أعاد الطالب التسليم',
  REVIEWED: 'قُيّم التسليم',
  REVIEW_UPDATED: 'عُدّل التقييم',
  REOPENED: 'أُعيد فتح التسليم',
}

export const ROLE_LABELS: Record<string, string> = {
  STUDENT: 'الطالب',
  MENTOR: 'المرشد',
  ADMIN: 'الإدارة',
}

export type Change = { label: string; from: string; to: string }

const statusText = (s?: SubmissionStatus | null) => (s ? statusMeta(s).label : '—')
const passedText = (v?: boolean | null) => (v === true ? 'اجتاز' : v === false ? 'يحتاج تعديل' : 'بلا قرار')

/** ما الذي سيتغيّر؟ — يُعرض في نافذة التأكيد قبل الحفظ. */
export function reviewChanges(
  kind: WorkKind,
  maxScore: number,
  before: { status: SubmissionStatus; score: number | null; certificatePassed: boolean | null; feedback: string | null },
  after: { status: SubmissionStatus; score: number | null; certificatePassed: boolean | null; feedback: string | null },
): Change[] {
  const changes: Change[] = []
  // «٨٠ من ١٠٠» لا «80 / 100»: الشرطة المائلة مع أرقام لاتينية تنقلب في RTL فتُقرأ معكوسة.
  const scoreText = (v: number | null) => (v == null ? '—' : `${formatArNumber(v)} من ${formatArNumber(maxScore)}`)
  if (before.score !== after.score) changes.push({ label: 'الدرجة', from: scoreText(before.score), to: scoreText(after.score) })
  if (kind === 'PROJECT' && before.certificatePassed !== after.certificatePassed)
    changes.push({ label: 'قرار الاجتياز', from: passedText(before.certificatePassed), to: passedText(after.certificatePassed) })
  if (before.status !== after.status)
    changes.push({ label: 'الحالة', from: statusText(before.status), to: statusText(after.status) })
  if ((before.feedback ?? '').trim() !== (after.feedback ?? '').trim())
    changes.push({ label: 'الملاحظات', from: before.feedback?.trim() ? 'نصّ سابق' : '—', to: after.feedback?.trim() ? 'نصّ محدَّث' : '—' })
  return changes
}

/** ما الذي يتغيّر بين لقطتين في السجلّ — سطر مختصر لكل حقل. */
export function snapshotChanges(event: HistoryEvent, maxScore: number): Change[] {
  if (!event.before) return []
  const b = event.before
  const a = event.after
  const out: Change[] = []
  const score = (v?: number | null) => (v == null ? '—' : `${formatArNumber(v)} من ${formatArNumber(maxScore)}`)
  if (b.score !== a.score) out.push({ label: 'الدرجة', from: score(b.score), to: score(a.score) })
  if (b.certificatePassed !== a.certificatePassed) out.push({ label: 'القرار', from: passedText(b.certificatePassed), to: passedText(a.certificatePassed) })
  if (b.status !== a.status) out.push({ label: 'الحالة', from: statusText(b.status), to: statusText(a.status) })
  return out
}

/** صياغة أثر العملية على الشهادة — بلا وعود لا يملكها المرشد. */
export function describeImpact(preview: ImpactPreview | null): { tone: Tone; title: string; lines: string[] } | null {
  if (!preview?.impact) return null
  const { before, after, certificate } = preview.impact
  const lines: string[] = []
  if (preview.certificateIssued) {
    if (preview.withdrawsCertificateBasis) {
      return {
        tone: 'error',
        title: 'للطالب شهادة صادرة لهذا المعسكر',
        lines: [
          `الشهادة رقم ${certificate?.certificateNumber ?? '—'} لن تُعدَّل ولن تُسحب تلقائياً.`,
          preview.blocked === 'ADMIN_ONLY'
            ? 'هذا الإجراء يسحب أساس اعتمادها، فالقرار للإدارة — تواصل معها لتنفيذه.'
            : 'هذا الإجراء يسحب أساس اعتمادها. سحب الشهادة إن لزم إجراءٌ منفصل.',
        ],
      }
    }
    return { tone: 'info', title: 'للطالب شهادة صادرة', lines: ['التعديل لا يمسّ الشهادة الصادرة ولا يغيّر قرار اعتماد المشروع.'] }
  }
  const from = READINESS_LABELS[before.status]?.label ?? before.status
  const to = READINESS_LABELS[after.status]?.label ?? after.status
  if (before.status === after.status) {
    lines.push(`حالة الشهادة تبقى: ${from}.`)
  } else {
    lines.push(`حالة الشهادة: ${from} ← ${to}.`)
  }
  if (before.projectsTotal > 0 && before.projectsPassed !== after.projectsPassed)
    lines.push(`المشاريع المعتمدة: ${formatArNumber(before.projectsPassed)} ← ${formatArNumber(after.projectsPassed)} من ${formatArNumber(after.projectsTotal)}.`)
  if (before.requiredTotal > 0 && before.requiredDone !== after.requiredDone)
    lines.push(`الأعمال المطلوبة المكتملة: ${formatArNumber(before.requiredDone)} ← ${formatArNumber(after.requiredDone)} من ${formatArNumber(after.requiredTotal)}.`)
  const worse = before.status !== 'BLOCKED' && after.status === 'BLOCKED'
  const better = before.status === 'BLOCKED' && after.status !== 'BLOCKED'
  return {
    tone: worse ? 'warning' : better ? 'success' : 'gray',
    title: worse ? 'سيفقد الطالب استحقاق الشهادة مؤقتاً' : better ? 'سيستوفي الطالب شروط الشهادة' : 'أثر الشهادة',
    lines,
  }
}

/** قيمة `datetime-local` تُفهم بتوقيت الرياض ⇒ ISO. */
export function riyadhLocalToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null
  const date = new Date(`${value}:00+03:00`)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export function formatRiyadh(value: string | null | undefined, withTime = true): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('ar-SA', {
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' } : {}),
    calendar: 'gregory',
    timeZone: 'Asia/Riyadh',
  }).format(date)
}
