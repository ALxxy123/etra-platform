import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { EnrollmentsService } from './enrollments.service';

function serviceWithPrisma(prisma: unknown) {
  return new EnrollmentsService(
    prisma as never,
    { create: vi.fn() } as never,
    { emitToUser: vi.fn() } as never,
    { dispatch: vi.fn() } as never,
  );
}

describe('EnrollmentsService.enroll', () => {
  it('rejects direct enrollment into a paid course', async () => {
    const service = serviceWithPrisma({
      course: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'course-1',
          title: 'Paid course',
          isFree: false,
          price: 100,
          status: 'PUBLISHED',
        }),
      },
    });

    await expect(service.enroll('student-1', 'course-1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects direct enrollment into an unpublished course', async () => {
    const service = serviceWithPrisma({
      course: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    });

    await expect(service.enroll('student-1', 'course-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('EnrollmentsService.enrollAfterPayment', () => {
  const freeCourse = {
    id: 'course-1',
    title: 'Course',
    isFree: false,
    price: 100,
    status: 'PUBLISHED',
    deletedAt: null,
  };

  it('reactivates a cancelled enrollment instead of failing on the unique key', async () => {
    // الاسترداد يترك السطر بحالة CANCELLED؛ إعادة الشراء كانت تفشل بـConflict
    // لأن @@unique([studentId, courseId]) يمنع إنشاء سطر ثانٍ.
    const update = vi.fn().mockResolvedValue({ id: 'enrollment-1' });
    const create = vi.fn();
    const service = serviceWithPrisma({
      course: { findFirst: vi.fn().mockResolvedValue(freeCourse) },
      enrollment: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'enrollment-1',
          status: 'CANCELLED',
          deletedAt: null,
          progressPercent: 40,
        }),
        update,
        create,
      },
    });

    await service.enrollAfterPayment('student-1', 'course-1');

    expect(create).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({
      where: { id: 'enrollment-1' },
      data: { status: 'ACTIVE', deletedAt: null, expiresAt: null },
    });
  });

  it('still rejects a duplicate purchase while the enrollment is live', async () => {
    const service = serviceWithPrisma({
      course: { findFirst: vi.fn().mockResolvedValue(freeCourse) },
      enrollment: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'enrollment-1',
          status: 'ACTIVE',
          deletedAt: null,
          progressPercent: 10,
        }),
        update: vi.fn(),
        create: vi.fn(),
      },
    });

    await expect(
      service.enrollAfterPayment('student-1', 'course-1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('EnrollmentsService.updateLessonProgress', () => {
  it('rejects marking a timed lesson complete before enough watched time', async () => {
    const service = serviceWithPrisma({
      lesson: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'lesson-1',
          durationSeconds: 100,
          deletedAt: null,
          module: { courseId: 'course-1' },
        }),
      },
      enrollment: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'enrollment-1',
          status: 'ACTIVE',
          progressPercent: 0,
        }),
      },
    });

    await expect(
      service.updateLessonProgress('student-1', {
        lessonId: 'lesson-1',
        watchedSeconds: 10,
        completed: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
