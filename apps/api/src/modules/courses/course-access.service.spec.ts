import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CourseAccessService } from './course-access.service';

const mentor = { id: 'mentor-1', role: 'MENTOR' } as never;

function build(enrollment: unknown) {
  const enrollmentFindFirst = vi.fn().mockResolvedValue(enrollment);
  const prisma = {
    assignmentSubmission: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'sub-1',
        studentId: 'student-1',
        assignment: { courseId: 'course-1', deletedAt: null },
      }),
    },
    mentorStudent: { findFirst: vi.fn().mockResolvedValue(null) },
    enrollment: { findFirst: enrollmentFindFirst },
  };
  return { service: new CourseAccessService(prisma as never), enrollmentFindFirst };
}

/**
 * ⚠️ ثغرة مُصلَحة: صلاحية مرشد المعسكر على تسليمات طالبه كانت تكتفي بوجود سطر
 * تسجيل غير محذوف — وسطر التسجيل يبقى بعد الاسترداد وسحب الوصول بحالة
 * `CANCELLED`. فبقي المرشد يقيّم ويعدّل درجات طالبٍ انتهت علاقته به.
 */
describe('CourseAccessService.ensureCanReviewSubmission', () => {
  it('يشترط تسجيلاً نشطاً لا مجرد سطر تسجيل', async () => {
    const { service, enrollmentFindFirst } = build(null);

    await expect(
      service.ensureCanReviewSubmission(mentor, 'sub-1'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const where = enrollmentFindFirst.mock.calls[0]![0].where;
    expect(where).toMatchObject({
      AND: [{ OR: [{ mentorId: 'mentor-1' }, { course: { mentorId: 'mentor-1' } }] }],
      studentId: 'student-1',
      courseId: 'course-1',
      status: { in: ['ACTIVE', 'COMPLETED'] },
    });
  });

  it('يسمح لمرشد تسجيلٍ نشط', async () => {
    const { service } = build({ id: 'enr-1' });

    await expect(
      service.ensureCanReviewSubmission(mentor, 'sub-1'),
    ).resolves.toBeUndefined();
  });
});
