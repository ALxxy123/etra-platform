import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AssignmentsService } from './assignments.service';

describe('AssignmentsService.submit', () => {
  it('rejects submissions from students not enrolled in the assignment course', async () => {
    const service = new AssignmentsService(
      {
        assignment: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'assignment-1',
            courseId: 'course-1',
            title: 'Assignment',
          }),
        },
        enrollment: {
          findFirst: vi.fn().mockResolvedValue(null),
        },
        assignmentSubmission: {
          upsert: vi.fn(),
        },
      } as never,
      { create: vi.fn() } as never,
      { emitToUser: vi.fn() } as never,
      {
        ensureStudentCourseEnrollment: vi
          .fn()
          .mockRejectedValue(new ForbiddenException('not enrolled')),
      } as never,
      { dispatch: vi.fn().mockResolvedValue(undefined) } as never,
    );

    await expect(
      service.submit('student-1', 'assignment-1', { content: 'answer' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
