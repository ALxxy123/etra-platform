import type { PrismaService } from '../../database/prisma/prisma.service';

type EnrollmentRef = { id: string; studentId: string; courseId: string };

/**
 * آخر نشاط تعلّم **فعلي** لكل تسجيل: تقدّم مثبت في درس، أو تسليم مهمة، أو
 * حضور مسجَّل في جلسة. تسجيل الدخول أو فتح صفحة ليس تعلّماً — ولو عُدّ لما
 * وصلت رسالة المتابعة لطالب يفتح المنصة ثم يغلقها.
 *
 * دفعة واحدة لصفحة كاملة (ثلاث استعلامات) لا ثلاث استعلامات لكل تسجيل.
 * غياب المفتاح من الخريطة = لا نشاط بعد.
 */
export async function lastLearningActivity(
  prisma: Pick<PrismaService, 'lessonProgress' | 'assignmentSubmission' | 'sessionParticipant'>,
  enrollments: EnrollmentRef[],
): Promise<Map<string, Date>> {
  const result = new Map<string, Date>();
  if (!enrollments.length) return result;

  const byPair = new Map(enrollments.map((row) => [`${row.studentId}:${row.courseId}`, row.id]));
  const studentIds = [...new Set(enrollments.map((row) => row.studentId))];
  const courseIds = [...new Set(enrollments.map((row) => row.courseId))];
  const note = (enrollmentId: string | undefined, at: Date | null | undefined) => {
    if (!enrollmentId || !at) return;
    const current = result.get(enrollmentId);
    if (!current || at > current) result.set(enrollmentId, at);
  };

  const [progress, submissions, attendance] = await Promise.all([
    prisma.lessonProgress.groupBy({
      by: ['enrollmentId'],
      where: {
        enrollmentId: { in: enrollments.map((row) => row.id) },
        OR: [{ watchedSeconds: { gt: 0 } }, { status: 'COMPLETED' }],
      },
      _max: { updatedAt: true },
    }),
    prisma.assignmentSubmission.findMany({
      where: {
        studentId: { in: studentIds },
        submittedAt: { not: null },
        assignment: { courseId: { in: courseIds } },
      },
      select: { studentId: true, submittedAt: true, assignment: { select: { courseId: true } } },
    }),
    prisma.sessionParticipant.findMany({
      where: {
        studentId: { in: studentIds },
        attended: true,
        session: { courseId: { in: courseIds } },
      },
      // تاريخ النشاط هو نهاية الجلسة التي حضرها، لا آخر تعديل على الصف.
      select: { studentId: true, session: { select: { courseId: true, endAt: true } } },
    }),
  ]);

  for (const row of progress) note(row.enrollmentId, row._max.updatedAt);
  for (const row of submissions) {
    note(byPair.get(`${row.studentId}:${row.assignment.courseId}`), row.submittedAt);
  }
  for (const row of attendance) {
    if (row.session.courseId) {
      note(byPair.get(`${row.studentId}:${row.session.courseId}`), row.session.endAt);
    }
  }
  return result;
}
