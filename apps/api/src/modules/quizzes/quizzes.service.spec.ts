import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { QuizzesService } from './quizzes.service';

describe('QuizzesService.startAttempt', () => {
  it('rejects attempts from students not enrolled in the quiz course', async () => {
    const service = new QuizzesService(
      {
        quiz: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'quiz-1',
            courseId: 'course-1',
            maxAttempts: 0,
          }),
        },
        quizAttempt: {
          count: vi.fn(),
          create: vi.fn(),
        },
      } as never,
      {
        ensureStudentCourseEnrollment: vi
          .fn()
          .mockRejectedValue(new ForbiddenException('not enrolled')),
      } as never,
    );

    await expect(service.startAttempt('student-1', 'quiz-1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
