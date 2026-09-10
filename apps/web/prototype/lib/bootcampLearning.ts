import { sessionState, type BootcampSession } from './bootcampSession'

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
  if (submission.status === 'RETURNED') return { label: 'مطلوب تعديل', tone: 'warning' }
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

export function assignmentTiming(
  dueAt: string | null | undefined,
  submission: StudentSubmission | null,
  now: Date = new Date(),
): 'ON_TIME' | 'OVERDUE' | 'LATE' {
  if (!dueAt) return 'ON_TIME'
  const due = new Date(dueAt).getTime()
  if (!Number.isFinite(due)) return 'ON_TIME'
  const awaiting = !submission || submission.status === 'PENDING' || submission.status === 'RETURNED'
  if (awaiting) return now.getTime() > due ? 'OVERDUE' : 'ON_TIME'
  const submitted = submission.submittedAt ? new Date(submission.submittedAt).getTime() : NaN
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
  return sessions.filter((session) => safeExternalUrl(session.recordingUrl) !== null)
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
