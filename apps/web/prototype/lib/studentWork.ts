import { assignmentTiming, effectiveDueAt, type CourseAssignment, type StudentSubmission } from './bootcampLearning'

/**
 * «الواجبات والاختبارات» — نموذج الصفحة الجامعة لكل معسكرات الطالب.
 *
 * الحالات تُشتقّ هنا لا في المكوّنات: البطاقة، وعدّاد الملخّص، وتبويب التصفية
 * يقرؤون الدالة نفسها، فلا يقول العدّاد «٣ بانتظارك» والقائمة تعرض اثنتين.
 */

export type EnrolledAssignment = CourseAssignment & {
  course: { id: string; title: string }
  submission: StudentSubmission | null
}

export type QuizBreakdown = {
  totalQuestions: number
  correct: number
  wrong: number
  unanswered: number
}

export type MyQuiz = {
  id: string
  courseId: string
  title: string
  description?: string | null
  passingScore: number
  timeLimitMin?: number | null
  maxAttempts: number
  course: { id: string; title: string }
  lesson?: { id: string; title: string } | null
  questionCount: number
  attemptsUsed: number
  bestScore: number | null
  passed: boolean
  canAttempt: boolean
  lastAttempt:
    | (QuizBreakdown & {
        id: string
        attemptNo: number
        score: number | null
        passed: boolean
        submittedAt?: string | null
      })
    | null
}

export type ReviewOutcome = 'CORRECT' | 'WRONG' | 'UNANSWERED'

export type AttemptReview = {
  attempt: {
    id: string
    attemptNo: number
    score: number | null
    passed: boolean
    startedAt?: string | null
    submittedAt?: string | null
  }
  quiz: { id: string; courseId: string; title: string; passingScore: number; maxAttempts: number }
  student: { id: string; fullName: string } | null
  breakdown: QuizBreakdown
  questions: {
    id: string
    text: string
    type: string
    points: number
    pointsAwarded: number
    outcome: ReviewOutcome
    selectedOptionId: string | null
    correctOptionId: string | null
    options: { id: string; text: string }[]
  }[]
}

type Tone = 'brand' | 'success' | 'warning' | 'error' | 'gray' | 'info'

export type WorkStage = 'TODO' | 'IN_REVIEW' | 'GRADED'

/** مرحلة المهمة من زاوية الطالب: ما ينتظره هو، وما ينتظر المرشد، وما انتهى. */
export function workStage(submission: StudentSubmission | null): WorkStage {
  if (!submission || submission.status === 'PENDING' || submission.status === 'RETURNED') return 'TODO'
  if (submission.status === 'GRADED') return 'GRADED'
  return 'IN_REVIEW'
}

export type QuizStage = 'NOT_STARTED' | 'RETRY' | 'PASSED' | 'EXHAUSTED'

export function quizStage(quiz: MyQuiz): QuizStage {
  if (quiz.passed) return 'PASSED'
  if (!quiz.canAttempt) return 'EXHAUSTED'
  return quiz.lastAttempt ? 'RETRY' : 'NOT_STARTED'
}

export const QUIZ_STAGE_LABEL: Record<QuizStage, { label: string; tone: Tone }> = {
  NOT_STARTED: { label: 'لم تبدأ', tone: 'info' },
  RETRY: { label: 'لم تجتز بعد', tone: 'warning' },
  PASSED: { label: 'ناجح', tone: 'success' },
  EXHAUSTED: { label: 'استنفدت المحاولات', tone: 'error' },
}

const DAY_MS = 86_400_000
const RIYADH_OFFSET_MS = 3 * 3_600_000

/**
 * الموعد نسبياً — «بعد ٣ أيام» تُقرأ في نظرة، والتاريخ الكامل يبقى في البطاقة.
 * الأيام تقويمية لا مقرَّبة من الساعات: موعدٌ الليلة بعد ساعتين «اليوم» لا «غداً».
 */
export function relativeDue(
  dueAt: string | null | undefined,
  now: Date = new Date(),
): { label: string; urgent: boolean; overdue: boolean } | null {
  if (!dueAt) return null
  const due = new Date(dueAt)
  if (!Number.isFinite(due.getTime())) return null
  // اليوم بتوقيت الرياض (UTC+3 بلا توقيت صيفي) كبقية مواعيد المعسكر، لا بمنطقة المتصفّح.
  const riyadhDay = (value: Date) => Math.floor((value.getTime() + RIYADH_OFFSET_MS) / DAY_MS)
  const days = riyadhDay(due) - riyadhDay(now)
  const overdue = due.getTime() < now.getTime()
  const count = (n: number) =>
    n === 1 ? 'يوم' : n === 2 ? 'يومين' : `${n.toLocaleString('ar-SA')} ${n <= 10 ? 'أيام' : 'يوماً'}`
  if (overdue) {
    if (days >= 0) return { label: 'انتهى الموعد اليوم', urgent: true, overdue }
    return { label: `متأخر ${count(-days)}`, urgent: true, overdue }
  }
  if (days === 0) return { label: 'الموعد اليوم', urgent: true, overdue }
  if (days === 1) return { label: 'الموعد غداً', urgent: true, overdue }
  return { label: `بعد ${count(days)}`, urgent: days <= 3, overdue }
}

/**
 * ترتيب «بانتظارك»: المتأخّر أولاً، ثم الأقرب موعداً، والمطلوب للشهادة قبل
 * الاختياري عند التساوي، وبلا موعد في الآخر.
 */
export function sortTodo(rows: EnrolledAssignment[]): EnrolledAssignment[] {
  const time = (row: EnrolledAssignment) => {
    const dueAt = effectiveDueAt(row.dueAt, row.submission)
    const value = dueAt ? new Date(dueAt).getTime() : NaN
    return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY
  }
  return [...rows].sort(
    (a, b) => time(a) - time(b) || Number(b.isRequired === true) - Number(a.isRequired === true),
  )
}

export type WorkSummary = {
  todo: number
  overdue: number
  inReview: number
  graded: number
  quizzesWaiting: number
  quizzesPassed: number
  /** متوسط أفضل درجة في الاختبارات التي خاضها الطالب، `null` بلا محاولة. */
  averageQuizScore: number | null
}

export function workSummary(
  assignments: EnrolledAssignment[],
  quizzes: MyQuiz[],
  now: Date = new Date(),
): WorkSummary {
  const stages = assignments.map((row) => workStage(row.submission))
  const scored = quizzes
    .map((quiz) => quiz.bestScore)
    .filter((score): score is number => typeof score === 'number')
  return {
    todo: stages.filter((stage) => stage === 'TODO').length,
    overdue: assignments.filter(
      (row) => assignmentTiming(row.dueAt, row.submission, now) === 'OVERDUE',
    ).length,
    inReview: stages.filter((stage) => stage === 'IN_REVIEW').length,
    graded: stages.filter((stage) => stage === 'GRADED').length,
    quizzesWaiting: quizzes.filter((quiz) => {
      const stage = quizStage(quiz)
      return stage === 'NOT_STARTED' || stage === 'RETRY'
    }).length,
    quizzesPassed: quizzes.filter((quiz) => quiz.passed).length,
    averageQuizScore: scored.length
      ? Math.round(scored.reduce((sum, score) => sum + score, 0) / scored.length)
      : null,
  }
}

/** معسكرات الطالب كما تظهر في مهامه واختباراته — لمرشّح المعسكر. */
export function workCourses(
  assignments: EnrolledAssignment[],
  quizzes: MyQuiz[],
): { id: string; title: string }[] {
  const byId = new Map<string, string>()
  for (const row of [...assignments, ...quizzes]) byId.set(row.course.id, row.course.title)
  return [...byId].map(([id, title]) => ({ id, title })).sort((a, b) => a.title.localeCompare(b.title, 'ar'))
}

/** «سؤال واحد / سؤالان / ٣ أسئلة / ١١ سؤالاً» — العدد العربي يغيّر المعدود. */
export function questionsLabel(count: number): string {
  if (count === 1) return 'سؤال واحد'
  if (count === 2) return 'سؤالان'
  const n = count.toLocaleString('ar-SA')
  return count >= 3 && count <= 10 ? `${n} أسئلة` : `${n} سؤالاً`
}

/** رابط المهمة داخل صفحة معسكرها — هناك نموذج التسليم الكامل وتفاصيل المهمة. */
export function assignmentHref(row: { id: string; courseId: string }): string {
  return `/student/bootcamps/${row.courseId}#work-${row.id}`
}
