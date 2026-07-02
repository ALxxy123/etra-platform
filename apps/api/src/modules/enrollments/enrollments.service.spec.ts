import { BadRequestException, NotFoundException } from '@nestjs/common';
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
