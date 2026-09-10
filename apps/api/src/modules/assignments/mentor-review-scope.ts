import type { Prisma } from '@prisma/client';

/**
 * التسليمات التي تنتظر مراجعة المرشد — **مصدر واحد** لطابور المراجعة
 * (`AssignmentsService.listPendingForMentor`) وعدّاد لوحة المرشد
 * (`UsersService.mentorDashboard`).
 *
 * كان العدّاد يكتب شرطاً أضيق من الطابور (الإسناد المباشر وحده)، فيقول
 * «لا شيء بانتظارك» لمرشد معسكر طابوره ممتلئ.
 *
 * فرعان:
 * - إسناد مباشر **لم يُنهَ** (`deletedAt: null` — كان ناقصاً في الاثنين).
 * - دورة يرشدها المرشد أو أنشأها: مرشد المعسكر لا يُسنَد إليه الطلاب فرداً
 *   فرداً، وعلاقته بهم عبر الدورة نفسها.
 */
export function pendingForMentorWhere(
  mentorId: string,
): Prisma.AssignmentSubmissionWhereInput {
  return {
    status: 'SUBMITTED',
    OR: [
      { student: { assignedMentors: { some: { mentorId, deletedAt: null } } } },
      {
        assignment: {
          course: {
            OR: [{ mentorId }, { createdById: mentorId }],
          },
        },
      },
    ],
  };
}
