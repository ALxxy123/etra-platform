export type PortfolioSubmission = {
  id: string
  assignmentId?: string | null
  status: string
  score?: number | null
  feedback?: string | null
  content?: string | null
  fileUrl?: string | null
  submittedAt?: string | null
  assignment?: { title?: string | null; courseId?: string | null } | null
}

export type PortfolioEntry = {
  id: string
  assignmentId: string
  title: string
  courseId: string | null
  score: number | null
  feedback: string | null
  submittedAt: string | null
}

export function buildPortfolioEntries(
  submissions: PortfolioSubmission[],
  assignments: Array<{
    id: string
    title: string
    courseId: string
    kind?: string | null
  }>,
): PortfolioEntry[] {
  const projects = new Map(
    assignments
      .filter((assignment) => assignment.kind === 'PROJECT')
      .map((assignment) => [assignment.id, assignment]),
  )
  return submissions
    .filter(
      (submission) =>
        submission.status === 'GRADED' &&
        Boolean(submission.assignmentId && projects.has(submission.assignmentId)),
    )
    .map((submission) => {
      const assignment = projects.get(submission.assignmentId as string)!
      return {
        id: submission.id,
        assignmentId: assignment.id,
        title: assignment.title,
        courseId: assignment.courseId,
        score: submission.score ?? null,
        feedback: submission.feedback?.trim() || null,
        submittedAt: submission.submittedAt ?? null,
      }
    })
}

export function certificationProgress(
  enrollments: Array<{
    courseId: string
    progressPercent?: number | null
    deliveryMode?: string | null
  }>,
  certificates: Array<{ courseTitle: string }>,
) {
  const issued = certificates.length
  const inProgress = enrollments.filter(
    (enrollment) =>
      enrollment.deliveryMode === 'RECORDED' &&
      (enrollment.progressPercent ?? 0) > 0 &&
      (enrollment.progressPercent ?? 0) < 100,
  ).length
  return { issued, inProgress }
}

export type DashboardAction = {
  kind: 'feedback' | 'learning' | 'assignments' | 'discover'
  title: string
  detail: string
  href: string
  action: string
}

export function selectDashboardAction(
  submissions: PortfolioSubmission[],
  course: { courseId: string; title: string; recorded: boolean } | null,
  assignmentsAvailable = true
): DashboardAction {
  if (course && !course.recorded) return { kind: 'learning', title: `استعد لخطوتك التالية في «${course.title}»`, detail: 'افتح المعسكر للاطلاع على الجلسات والمهام المطلوبة.', href: `/student/bootcamps/${course.courseId}`, action: 'اعرض الخطوة التالية' };
  if (!assignmentsAvailable && !course) return { kind: 'assignments', title: 'تعذّر تحديد خطوتك التالية', detail: 'لم نتمكن من تحميل حالة تسليماتك الآن.', href: '/student/assignments', action: 'حاول من صفحة الواجبات' };
  const returned = submissions.find(
    (submission) => submission.status === 'RETURNED',
  )
  if (returned) {
    const title = returned.assignment?.title ?? 'التسليم المُعاد'
    return {
      kind: 'feedback',
      title: `راجع ملاحظات المرشد على «${title}»`,
      detail:
        returned.feedback?.trim() ||
        'طلب المرشد تعديلاً على هذا التسليم قبل تقييمه.',
      href: `/student/assignments/${returned.id}`,
      action: 'اقرأ الملاحظات',
    }
  }
  if (course) {
    return {
      kind: 'learning',
      title: course.recorded
        ? `تابع تعلّمك في «${course.title}»`
        : `استعد لخطوتك التالية في «${course.title}»`,
      detail: course.recorded
        ? 'افتح المعسكر للانتقال إلى الدرس التالي في مسارك.'
        : 'افتح المعسكر لترى موعد الجلسة القادمة والمهام المطلوبة.',
      href: `/student/bootcamps/${course.courseId}`,
      action: course.recorded ? 'تابع التعلّم' : 'اعرض الخطوة التالية',
    }
  }
  if (submissions.some((submission) => submission.status !== 'GRADED')) {
    return {
      kind: 'assignments',
      title: 'تابع تسليماتك الحالية',
      detail: 'لديك تسليمات ما زالت بانتظار الإجراء أو التقييم.',
      href: '/student/assignments',
      action: 'افتح الواجبات',
    }
  }
  return {
    kind: 'discover',
    title: 'ابدأ خطوتك التعليمية التالية',
    detail: 'لا توجد خطوة معلقة في حسابك الآن.',
    href: '/bootcamps',
    action: 'استكشف المعسكرات',
  }
}
