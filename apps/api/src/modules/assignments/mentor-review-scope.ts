import type { Prisma } from '@prisma/client';
import { activeEnrollmentWhere } from '../enrollments/enrollment-active';

/**
 * نطاق تسليمات المرشد — **مصدر واحد** لكل ما يقرأ تسليمات طلابه أو يكتب فيها:
 * مركز التسليمات (`SubmissionReviewService`)، وعدّاد لوحة المرشد
 * (`UsersService.mentorDashboard`)، والملخّص الأسبوعي (`LifecycleScheduler`)،
 * وحارس الكتابة (`SubmissionReviewService.ensureCanManage`).
 *
 * كان كلٌّ منها يكتب شرطه بنفسه، فافترقت:
 * - الطابور كان يُظهر تسليمات دورةٍ **أنشأها** المرشد (`createdById`) والحارس
 *   يرفض تقييمها ⇒ صفٌّ يُعرض ثم يُرفض بـ403.
 * - الطابور لم يكن يشترط تسجيلاً **نشطاً** في مسار الدورة، والحارس يشترطه ⇒
 *   طالبٌ مُسترَدّ أو مسحوب الوصول يبقى في القائمة بلا إمكان تقييم.
 *
 * المسارات:
 * - **إشراف** (`supervised`): تسجيل نشط للطالب في الدورة، والمرشد مُسنَدٌ على
 *   التسجيل نفسه أو مرشدٌ للدورة. يفتح الواجبات والمشاريع معاً.
 * - **تفويض شامل** (`delegated`): إسناد إرشاد عام قائم (`MentorStudent`) — قرار
 *   إداري صريح يمنح ملف الطالب كله — مع تسجيل نشط للطالب في الدورة. يفتح
 *   **الواجبات وحدها**: اعتماد المشروع النهائي يمسّ الشهادة، فهو لمن يشرف على
 *   التسجيل نفسه (القاعدة قائمة قبل هذا التغيير في `review`).
 *
 * والزوج (طالب، دورة) كامل دائماً: إشراف المرشد على طالبٍ في معسكر لا يفتح
 * تسليمات الطالب نفسه في معسكر آخر.
 */
export interface ReviewScopePair {
  studentId: string;
  courseId: string;
}

export interface MentorReviewScope {
  supervised: ReviewScopePair[];
  delegated: ReviewScopePair[];
}

type ScopeReader = {
  enrollment: {
    findMany(args: Prisma.EnrollmentFindManyArgs): Promise<
      Array<{ studentId: string; courseId: string }>
    >;
  };
  mentorStudent: {
    findMany(args: Prisma.MentorStudentFindManyArgs): Promise<
      Array<{ studentId: string }>
    >;
  };
};

export async function loadMentorReviewScope(
  db: ScopeReader,
  mentorId: string,
): Promise<MentorReviewScope> {
  const [supervised, delegatedStudents] = await Promise.all([
    db.enrollment.findMany({
      where: {
        ...activeEnrollmentWhere(),
        course: { deletedAt: null },
        AND: [{ OR: [{ mentorId }, { course: { mentorId } }] }],
      },
      select: { studentId: true, courseId: true },
    }),
    db.mentorStudent.findMany({
      where: { mentorId, deletedAt: null },
      select: { studentId: true },
    }),
  ]);
  const delegated = delegatedStudents.length
    ? await db.enrollment.findMany({
        where: {
          ...activeEnrollmentWhere(),
          course: { deletedAt: null },
          studentId: { in: delegatedStudents.map((row) => row.studentId) },
        },
        select: { studentId: true, courseId: true },
      })
    : [];
  const key = (pair: ReviewScopePair) => `${pair.studentId}:${pair.courseId}`;
  const supervisedKeys = new Set(supervised.map(key));
  return {
    supervised: unique(supervised),
    delegated: unique(delegated.filter((pair) => !supervisedKeys.has(key(pair)))),
  };
}

function unique(pairs: ReviewScopePair[]): ReviewScopePair[] {
  const seen = new Map<string, ReviewScopePair>();
  for (const pair of pairs) {
    seen.set(`${pair.studentId}:${pair.courseId}`, {
      studentId: pair.studentId,
      courseId: pair.courseId,
    });
  }
  return [...seen.values()];
}

/** يجمع الأزواج بالدورة: فرعٌ لكل دورة بدل فرعٍ لكل طالب. */
function byCourse(pairs: ReviewScopePair[]): Map<string, string[]> {
  const grouped = new Map<string, string[]>();
  for (const { studentId, courseId } of pairs) {
    const list = grouped.get(courseId) ?? [];
    list.push(studentId);
    grouped.set(courseId, list);
  }
  return grouped;
}

/** شرطٌ لا يطابق شيئاً — نطاق فارغ لا يعني «كل التسليمات». */
const NOTHING: Prisma.AssignmentSubmissionWhereInput = { id: { in: [] } };

export function mentorScopeWhere(
  scope: MentorReviewScope,
): Prisma.AssignmentSubmissionWhereInput {
  const branches: Prisma.AssignmentSubmissionWhereInput[] = [];
  for (const [courseId, studentIds] of byCourse(scope.supervised)) {
    branches.push({
      studentId: { in: studentIds },
      assignment: { courseId, deletedAt: null },
    });
  }
  for (const [courseId, studentIds] of byCourse(scope.delegated)) {
    branches.push({
      studentId: { in: studentIds },
      assignment: { courseId, deletedAt: null, kind: 'HOMEWORK' },
    });
  }
  return branches.length ? { OR: branches } : NOTHING;
}

/** التسليمات التي تنتظر تقييم المرشد — العدّاد والملخّص والتبويب الأول. */
export function pendingForMentorWhere(
  scope: MentorReviewScope,
): Prisma.AssignmentSubmissionWhereInput {
  return { AND: [{ status: 'SUBMITTED' }, mentorScopeWhere(scope)] };
}

/**
 * هل يقع تسليمٌ بعينه في النطاق؟ — الحارس يسأل السؤال نفسه الذي تبني به
 * القائمة شرطها، فلا يُعرض ما يُرفض ولا يُرفض ما يُعرض.
 */
export function scopeCovers(
  scope: MentorReviewScope,
  submission: { studentId: string; courseId: string; kind: 'HOMEWORK' | 'PROJECT' },
): boolean {
  const match = (pair: ReviewScopePair) =>
    pair.studentId === submission.studentId &&
    pair.courseId === submission.courseId;
  if (scope.supervised.some(match)) return true;
  return submission.kind === 'HOMEWORK' && scope.delegated.some(match);
}
