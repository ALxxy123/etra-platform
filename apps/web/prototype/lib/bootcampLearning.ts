import { nextSession, sessionState, type BootcampSession } from './bootcampSession'

export type AssignmentKind = 'HOMEWORK' | 'PROJECT'

export type CourseAssignment = {
  id: string
  courseId: string
  title: string
  kind?: AssignmentKind | null
  isRequired?: boolean | null
  description?: string | null
  requirements?: string | null
  deliverables?: string | null
  rubric?: string | null
  dueAt?: string | null
  maxScore: number
}

export type SubmissionStatus = 'SUBMITTED' | 'RETURNED' | 'REVIEWED' | 'GRADED' | string

export type StudentSubmission = {
  id: string
  assignmentId: string
  status: SubmissionStatus
  content?: string | null
  fileUrl?: string | null
  score?: number | null
  feedback?: string | null
  submittedAt?: string | null
  /** قرار اجتياز المشروع (المشاريع وحدها). */
  certificatePassed?: boolean | null
  /** رقم النسخة المسلّمة — ١ للأولى. */
  attempt?: number | null
  /** «إعادة فتح التسليم» من المرشد: السبب والتعليمات والموعد الخاص بالطالب. */
  reopenReason?: string | null
  reopenInstructions?: string | null
  reopenedAt?: string | null
  resubmitDueAt?: string | null
}

export type LearnerCourseWork = CourseAssignment & {
  kind: AssignmentKind
  isRequired: boolean
  submission: StudentSubmission | null
}

export function mergeCourseWork(
  assignments: CourseAssignment[],
  submissions: StudentSubmission[],
): LearnerCourseWork[] {
  const byAssignment = new Map(submissions.map((row) => [row.assignmentId, row]))
  return assignments.map((row) => ({
    ...row,
    kind: row.kind === 'PROJECT' ? 'PROJECT' : 'HOMEWORK',
    isRequired: row.isRequired === true,
    submission: byAssignment.get(row.id) ?? null,
  }))
}

export function assignmentState(submission: StudentSubmission | null): {
  label: string
  tone: 'brand' | 'success' | 'warning' | 'gray'
} {
  if (!submission || submission.status === 'PENDING') return { label: 'لم يُسلَّم', tone: 'gray' }
  if (submission.status === 'GRADED') return { label: 'مُقيَّم', tone: 'success' }
  if (submission.status === 'RETURNED')
    return { label: submission.reopenedAt ? 'أُعيد فتحه للتعديل' : 'مطلوب تعديل', tone: 'warning' }
  if (submission.status === 'REVIEWED') return { label: 'تمت المراجعة', tone: 'brand' }
  return { label: 'قيد المراجعة', tone: 'brand' }
}

export type LessonProgressSummary = { lessonId: string; status: string }

export function continueLessonId(
  lessonIds: string[],
  progress: LessonProgressSummary[],
): string | null {
  const active = progress.find((row) => row.status === 'IN_PROGRESS' && lessonIds.includes(row.lessonId))
  if (active) return active.lessonId
  const completed = new Set(progress.filter((row) => row.status === 'COMPLETED').map((row) => row.lessonId))
  return lessonIds.find((id) => !completed.has(id)) ?? lessonIds[0] ?? null
}

/**
 * الموعد الذي يخصّ هذا الطالب: موعد إعادة التسليم الاستثنائي إن أعاد المرشد
 * فتح تسليمه بموعد، وإلا موعد المهمة العام. الموعد الخاص لا يمسّ زملاءه.
 */
export function effectiveDueAt(
  dueAt: string | null | undefined,
  submission: StudentSubmission | null,
): string | null {
  if (submission?.status === 'RETURNED' && submission.resubmitDueAt) return submission.resubmitDueAt
  return dueAt ?? null
}

export function assignmentTiming(
  assignmentDueAt: string | null | undefined,
  submission: StudentSubmission | null,
  now: Date = new Date(),
): 'ON_TIME' | 'OVERDUE' | 'LATE' {
  const dueAt = effectiveDueAt(assignmentDueAt, submission)
  if (!dueAt) return 'ON_TIME'
  const due = new Date(dueAt).getTime()
  if (!Number.isFinite(due)) return 'ON_TIME'
  const awaiting = !submission || submission.status === 'PENDING' || submission.status === 'RETURNED'
  if (awaiting) return now.getTime() > due ? 'OVERDUE' : 'ON_TIME'
  const submitted = submission.submittedAt ? new Date(submission.submittedAt).getTime() : NaN
  // نسخةٌ أُرسلت بعد «إعادة فتح» طلبها المرشد ليست تأخّراً عن موعد المهمة العام.
  const reopened = submission.reopenedAt ? new Date(submission.reopenedAt).getTime() : NaN
  if (Number.isFinite(reopened) && Number.isFinite(submitted) && submitted >= reopened) return 'ON_TIME'
  return Number.isFinite(submitted) && submitted > due ? 'LATE' : 'ON_TIME'
}

export function safeExternalUrl(value: string | null | undefined): string | null {
  if (!value) return null
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? parsed.toString()
      : null
  } catch {
    return null
  }
}

export function replaySessions(sessions: BootcampSession[]): BootcampSession[] {
  return sessions.filter((session) => session.hasAutoRecording || safeExternalUrl(session.recordingUrl) !== null)
}

/**
 * جلسة انتهت ولم يُسجَّل حضور الطالب فيها.
 *
 * «لم يُسجَّل» لا «فاتتك»: الحضور يُعلَّم بزرّ الدخول أو بيد المرشد، وجلسات
 * سبقت هذا التعليم حضورها `false` افتراضياً. فالعبارة تقول ما تعرفه القاعدة.
 */
export function isMissedSession(session: BootcampSession, now: Date = new Date()): boolean {
  return sessionState(session, now) === 'ENDED' && session.attended !== true
}

export function missedSessions(sessions: BootcampSession[], now: Date = new Date()): BootcampSession[] {
  return sessions.filter((session) => isMissedSession(session, now))
}

/** مكتبة التسجيلات: ما لم يُسجَّل حضوره أولاً — هو ما جاء الطالب ليعوّضه. */
export function orderedReplays(sessions: BootcampSession[], now: Date = new Date()): BootcampSession[] {
  const replays = replaySessions(sessions)
  return [
    ...replays.filter((session) => isMissedSession(session, now)),
    ...replays.filter((session) => !isMissedSession(session, now)),
  ]
}

/** التقييم النهائي يُغلق التسليم — الخادم يرفض إعادة تسليم ما قُيّم. */
export function canResubmit(submission: StudentSubmission | null): boolean {
  return submission?.status !== 'GRADED'
}

/** ما يُحتسب «سُلِّم» لشرط الشهادة — مطابق لـ`assertRequiredWorkCompleted` في الخادم. */
const COUNTS_AS_SUBMITTED = new Set(['SUBMITTED', 'REVIEWED', 'GRADED'])

export function isSubmittedForCertificate(submission: StudentSubmission | null): boolean {
  return submission !== null && COUNTS_AS_SUBMITTED.has(submission.status)
}

export type OutlineModule = {
  title: string
  lessons: Array<{ id: string; title: string }>
}

export type LessonOutline = {
  total: number
  completed: number
  next: { lessonId: string; title: string; moduleTitle: string } | null
}

/** موقع الطالب من المحتوى: كم أنجز، وما الدرس التالي ووحدته. */
export function lessonOutline(
  modules: OutlineModule[],
  progress: LessonProgressSummary[],
): LessonOutline {
  const lessons = modules.flatMap((module) =>
    module.lessons.map((lesson) => ({ ...lesson, moduleTitle: module.title })),
  )
  const ids = lessons.map((lesson) => lesson.id)
  const done = new Set(
    progress.filter((row) => row.status === 'COMPLETED').map((row) => row.lessonId),
  )
  const nextId = continueLessonId(ids, progress)
  const next = lessons.find((lesson) => lesson.id === nextId)
  return {
    total: lessons.length,
    completed: ids.filter((id) => done.has(id)).length,
    next: next ? { lessonId: next.id, title: next.title, moduleTitle: next.moduleTitle } : null,
  }
}

export type CertificatePath = {
  /** `null` حين لا دروس — فلا شرط محتوى يُعرض. */
  content: { percent: number } | null
  /** `null` حين لا مهام مطلوبة. */
  required: { done: number; total: number; nextId: string | null } | null
}

/**
 * «طريقك إلى الشهادة»: الشروط التي يفرضها الخادم فعلاً لا غيرها — إتمام الدروس
 * (للإصدار التلقائي) وتسليم المهام المطلوبة (لأي إصدار). `null` إن لم يوجد شرط.
 */
export function certificatePath(
  lessonsTotal: number,
  progressPercent: number,
  work: LearnerCourseWork[],
): CertificatePath | null {
  const required = work.filter((row) => row.isRequired)
  const content = lessonsTotal > 0
    ? { percent: Math.min(100, Math.max(0, Math.round(progressPercent))) }
    : null
  const outstanding = required.filter((row) => !isSubmittedForCertificate(row.submission))
  const requiredSummary = required.length
    ? {
        done: required.length - outstanding.length,
        total: required.length,
        nextId: outstanding[0]?.id ?? null,
      }
    : null
  if (!content && !requiredSummary) return null
  return { content, required: requiredSummary }
}

// ---------------------------------------------------------------------------
// «خطوتك التالية»
// ---------------------------------------------------------------------------

/** نافذة «يُستحقّ قريباً»: ثلاثة أيام تكفي للتخطيط ولا تُغرق الطالب بما بعدها. */
export const DUE_SOON_MS = 72 * 60 * 60 * 1000

/** الخطوة الواحدة التي تُبرز أعلى صفحة المعسكر — بترتيب الأولوية. */
export type BootcampNextStep =
  /** جلسة جارية أو يُفتح دخولها الآن. */
  | { kind: 'JOIN'; session: BootcampSession; live: boolean }
  /** واجب فات موعده ولم يُسلَّم (أو أُعيد للتعديل). */
  | { kind: 'OVERDUE'; work: LearnerCourseWork }
  /** أعاده المرشد للتعديل وموعده لم يفُت. */
  | { kind: 'REVISE'; work: LearnerCourseWork }
  /** موعده خلال `DUE_SOON_MS`. */
  | { kind: 'DUE_SOON'; work: LearnerCourseWork }
  /** جلسة لم يُسجَّل حضوره فيها وتسجيلها جاهز. */
  | { kind: 'CATCH_UP'; session: BootcampSession }
  | { kind: 'LESSON'; lesson: NonNullable<LessonOutline['next']> }
  /** مهمة متبقية، بلا موعد أو بموعد أبعد من نافذة الاستحقاق القريب. */
  | { kind: 'WORK'; work: LearnerCourseWork }
  /** لا شيء عاجل: الجلسة القادمة بعدٍّ تنازلي. */
  | { kind: 'WAIT_SESSION'; session: BootcampSession }
  | { kind: 'DONE' }

export type BootcampAgenda = {
  step: BootcampNextStep
  /** الجلسة الجارية أو أقرب قادمة — «متى جلستي؟». */
  upcoming: BootcampSession | null
  /** «ما المتأخّر؟» — المطلوب للشهادة أولاً ثم الأقدم موعداً. */
  overdue: LearnerCourseWork[]
  dueSoon: LearnerCourseWork[]
  missed: BootcampSession[]
}

/** بانتظار الطالب: لم يُسلَّم، أو أعاده المرشد للتعديل. */
function isAwaitingStudent(submission: StudentSubmission | null): boolean {
  return !submission || submission.status === 'PENDING' || submission.status === 'RETURNED'
}

function dueTime(row: LearnerCourseWork): number {
  const due = row.dueAt ? new Date(row.dueAt).getTime() : NaN
  return Number.isFinite(due) ? due : Number.POSITIVE_INFINITY
}

/**
 * جواب صفحة المعسكر عن ثلاثة أسئلة قبل أي تمرير: ما خطوتي التالية؟ متى
 * جلستي؟ ما المتأخّر؟
 *
 * الأولوية مقصودة: ما يفوت بمرور الدقائق (بثّ جارٍ) يسبق ما فات أصلاً (واجب
 * متأخّر)، وهذا يسبق ما سيفوت قريباً، ثم التعويض والتعلّم الذاتي، ثم الانتظار.
 * دالّة خالصة تأخذ «الآن» وسيطاً — لا تقرأ الساعة، فتُختبر كل حالة بلا تزييف.
 */
export function bootcampAgenda(input: {
  sessions: BootcampSession[]
  work: LearnerCourseWork[]
  outline: LessonOutline
  now?: Date
}): BootcampAgenda {
  const now = input.now ?? new Date()
  const upcoming = nextSession(input.sessions, now)
  const awaiting = input.work.filter((row) => isAwaitingStudent(row.submission))

  const overdue = awaiting
    .filter((row) => assignmentTiming(row.dueAt, row.submission, now) === 'OVERDUE')
    .sort((a, b) => Number(b.isRequired) - Number(a.isRequired) || dueTime(a) - dueTime(b))
  const dueSoon = awaiting
    .filter((row) => {
      const due = dueTime(row)
      return due > now.getTime() && due - now.getTime() <= DUE_SOON_MS
    })
    .sort((a, b) => dueTime(a) - dueTime(b))
  const revise = awaiting.find(
    (row) => row.submission?.status === 'RETURNED' && !overdue.includes(row),
  )
  const missed = missedSessions(input.sessions, now)
  const catchUp = missed.find((session) => safeExternalUrl(session.recordingUrl) !== null)
  const lessonsLeft = input.outline.total > 0 && input.outline.completed < input.outline.total
  const remaining = [...awaiting].sort(
    (a, b) => Number(b.isRequired) - Number(a.isRequired) || dueTime(a) - dueTime(b),
  )[0]

  const upcomingState = upcoming ? sessionState(upcoming, now) : null
  const step: BootcampNextStep =
    upcoming && (upcomingState === 'RUNNING' || upcomingState === 'SOON')
      ? { kind: 'JOIN', session: upcoming, live: upcomingState === 'RUNNING' }
      : overdue[0]
        ? { kind: 'OVERDUE', work: overdue[0] }
        : revise
          ? { kind: 'REVISE', work: revise }
          : dueSoon[0]
            ? { kind: 'DUE_SOON', work: dueSoon[0] }
            : catchUp
              ? { kind: 'CATCH_UP', session: catchUp }
              : lessonsLeft && input.outline.next
                ? { kind: 'LESSON', lesson: input.outline.next }
                : remaining
                  ? { kind: 'WORK', work: remaining }
                  : upcoming
                    ? { kind: 'WAIT_SESSION', session: upcoming }
                    : { kind: 'DONE' }

  return { step, upcoming, overdue, dueSoon, missed }
}
