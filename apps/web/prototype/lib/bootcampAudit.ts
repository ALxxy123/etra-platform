import type { CourseAssignment } from './bootcampLearning'

/**
 * فحص جودة محتوى المعسكر للمعاينة: ما الذي أرفقه المرشد، وما الناقص فيه.
 *
 * دالة نقيّة تُختبر وحدها — الصفحة تعرض نتيجتها ولا تقرّر شيئاً. المستويات:
 * - `error`: يراه الطالب معطوباً (درس فيديو بلا مقطع، اختبار بلا أسئلة لا يظهر).
 * - `warning`: يعمل لكنه ناقص (مهمة بلا وصف، مشروع بلا معايير تقييم).
 * - `info`: للعلم (مقطع بانتظار موافقتك، مهمة بلا موعد).
 */

export type AuditSeverity = 'error' | 'warning' | 'info'

export type AuditIssue = {
  severity: AuditSeverity
  /** مكان الملاحظة كما يقرؤه الأدمن: «الوحدة ٢ · درس كذا». */
  where: string
  message: string
  /** مرساة القسم في الصفحة (`audit-quiz-<id>` …) للانتقال إليه. */
  anchor?: string
  /** درس الملاحظة — تفتحه المعاينة في مشغّل الدرس. */
  lessonId?: string
}

export type AuditLesson = {
  id: string
  title: string
  type: string
  bunnyVideoId?: string | null
  videoUploadId?: string | null
  videoUrl?: string | null
  _count?: { videoUploads: number }
}

export type AuditModule = { id: string; title: string; lessons: AuditLesson[] }

export type AuditAssignment = CourseAssignment & {
  lessonId?: string | null
  _count?: { submissions: number }
}

export type AuditQuizOption = { id: string; text: string; isCorrect: boolean; order: number }

export type AuditQuiz = {
  id: string
  title: string
  description?: string | null
  passingScore: number
  timeLimitMin?: number | null
  maxAttempts: number
  lesson?: { id: string; title: string } | null
  _count?: { attempts: number }
  questions: {
    id: string
    type: string
    text: string
    points: number
    order: number
    options: AuditQuizOption[]
  }[]
}

const blank = (value?: string | null) => !value?.trim()

export function auditBootcamp(input: {
  modules: AuditModule[]
  assignments: AuditAssignment[]
  quizzes: AuditQuiz[]
}): AuditIssue[] {
  const issues: AuditIssue[] = []

  input.modules.forEach((module, index) => {
    const where = `الوحدة ${(index + 1).toLocaleString('ar-SA')} · ${module.title}`
    if (!module.lessons.length) {
      issues.push({ severity: 'warning', where, message: 'وحدة بلا دروس.' })
    }
    for (const lesson of module.lessons) {
      const lessonWhere = `${where} · ${lesson.title}`
      if (lesson.type === 'VIDEO' && blank(lesson.bunnyVideoId) && blank(lesson.videoUploadId) && blank(lesson.videoUrl)) {
        issues.push({
          severity: 'error',
          where: lessonWhere,
          lessonId: lesson.id,
          message: 'درس فيديو بلا مقطع — يرى الطالب صفحة فارغة.',
        })
      }
      const pending = lesson._count?.videoUploads ?? 0
      if (pending > 0) {
        issues.push({
          severity: 'info',
          where: lessonWhere,
          lessonId: lesson.id,
          message: 'مقطع مرفوع عبر المنصة بانتظار موافقة الإدارة.',
        })
      }
    }
  })

  for (const row of input.assignments) {
    const where = `${row.kind === 'PROJECT' ? 'مشروع' : 'واجب'} · ${row.title}`
    const anchor = `audit-work-${row.id}`
    if ([row.description, row.requirements, row.deliverables].every(blank)) {
      issues.push({ severity: 'warning', where, anchor, message: 'بلا وصف ولا متطلبات — لن يعرف الطالب المطلوب.' })
    }
    if (row.kind === 'PROJECT' && blank(row.rubric)) {
      issues.push({ severity: 'warning', where, anchor, message: 'مشروع بلا معايير تقييم.' })
    }
    if (!row.dueAt) {
      issues.push({ severity: 'info', where, anchor, message: 'بلا موعد تسليم.' })
    }
  }

  for (const quiz of input.quizzes) {
    const where = `اختبار · ${quiz.title}`
    const anchor = `audit-quiz-${quiz.id}`
    if (!quiz.questions.length) {
      issues.push({ severity: 'error', where, anchor, message: 'بلا أسئلة — لا يظهر للطالب أصلاً.' })
      continue
    }
    if (quiz.passingScore === 0) {
      issues.push({ severity: 'warning', where, anchor, message: 'درجة النجاح صفر — ينجح فيه الجميع.' })
    }
    quiz.questions.forEach((question, index) => {
      const correct = question.options.filter((option) => option.isCorrect).length
      if (correct !== 1) {
        issues.push({
          severity: 'error',
          where: `${where} · سؤال ${(index + 1).toLocaleString('ar-SA')}`,
          anchor,
          message: correct ? 'أكثر من إجابة صحيحة.' : 'بلا إجابة صحيحة — لن يصيبه أحد.',
        })
      }
    })
  }

  if (!input.assignments.length && !input.quizzes.length) {
    issues.push({ severity: 'info', where: 'المعسكر', message: 'لم يُرفق المرشد واجبات ولا اختبارات بعد.' })
  }

  const rank: Record<AuditSeverity, number> = { error: 0, warning: 1, info: 2 }
  return issues.sort((a, b) => rank[a.severity] - rank[b.severity])
}

export function auditCounts(issues: AuditIssue[]): Record<AuditSeverity, number> {
  return {
    error: issues.filter((issue) => issue.severity === 'error').length,
    warning: issues.filter((issue) => issue.severity === 'warning').length,
    info: issues.filter((issue) => issue.severity === 'info').length,
  }
}
