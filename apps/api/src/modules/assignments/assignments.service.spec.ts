import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AssignmentsService } from './assignments.service';

it('includes individually assigned student/course pairs in the review queue', async () => {
  const findMany = vi.fn().mockResolvedValue([]);
  const prisma = {
    enrollment: { findMany: vi.fn().mockResolvedValue([{ studentId: 'student-a', courseId: 'course-a' }]) },
    assignmentSubmission: { findMany, count: vi.fn().mockResolvedValue(0) },
    $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
  };
  const service = new AssignmentsService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never);
  await service.listPendingForMentor('individual-mentor');
  expect(findMany.mock.calls[0]?.[0].where.OR).toContainEqual({
    studentId: 'student-a', assignment: { courseId: 'course-a' },
  });
});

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
      { dispatch: vi.fn().mockResolvedValue(undefined) } as never,
    );

    await expect(
      service.submit('student-1', 'assignment-1', { content: 'answer' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('clears prior review state and notifies the course mentor fallback on resubmit', async () => {
    const upsert = vi.fn().mockResolvedValue({ id: 'submission-1' });
    const notify = vi.fn().mockRejectedValue(new Error('notification offline'));
    const emit = vi.fn();
    const service = new AssignmentsService(
      {
        assignment: { findFirst: vi.fn().mockResolvedValue({ id: 'assignment-1', courseId: 'course-1', title: 'Project' }) },
        enrollment: { findFirst: vi.fn().mockResolvedValue({ id: 'enrollment-1', mentorId: null, progressPercent: 70 }) },
        course: { findUnique: vi.fn().mockResolvedValue({ mentorId: 'course-mentor' }) },
        assignmentSubmission: {
          findUnique: vi.fn().mockResolvedValue({ status: 'RETURNED' }),
          upsert,
        },
      } as never,
      { create: notify } as never,
      { emitToUser: emit } as never,
      { ensureStudentCourseEnrollment: vi.fn() } as never,
      { dispatch: vi.fn() } as never,
      { dispatch: vi.fn() } as never,
    );

    await expect(
      service.submit('student-1', 'assignment-1', { content: 'new answer' }),
    ).resolves.toEqual({ id: 'submission-1' });

    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({
        content: 'new answer',
        fileUrl: null,
        score: null,
        feedback: null,
        reviewedById: null,
        reviewedAt: null,
      }),
    }));
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userId: 'course-mentor' }));
    expect(emit).toHaveBeenCalledWith('course-mentor', expect.any(String), expect.any(Object));
  });

  it('dispatches certificate issuance after final required submission at 100% progress', async () => {
    const dispatch = vi.fn().mockRejectedValue(new Error('queue offline'));
    const service = new AssignmentsService(
      {
        assignment: { findFirst: vi.fn().mockResolvedValue({ id: 'assignment-1', courseId: 'course-1', title: 'Project', isRequired: true }) },
        enrollment: { findFirst: vi.fn().mockResolvedValue({ id: 'enrollment-1', mentorId: null, progressPercent: 100 }) },
        course: { findUnique: vi.fn().mockResolvedValue({ mentorId: null }) },
        assignmentSubmission: {
          findUnique: vi.fn().mockResolvedValue(null),
          upsert: vi.fn().mockResolvedValue({ id: 'submission-1' }),
        },
      } as never,
      { create: vi.fn() } as never,
      { emitToUser: vi.fn() } as never,
      { ensureStudentCourseEnrollment: vi.fn() } as never,
      { dispatch: vi.fn() } as never,
      { dispatch } as never,
    );

    await expect(
      service.submit('student-1', 'assignment-1', { content: 'done' }),
    ).resolves.toEqual({ id: 'submission-1' });

    expect(dispatch).toHaveBeenCalledWith({ enrollmentId: 'enrollment-1', studentId: 'student-1', courseId: 'course-1' });
  });
});

describe('AssignmentsService — قفل ما قُيّم نهائياً', () => {
  it('يرفض إعادة التسليم بعد التقييم النهائي ولا يمسّ الدرجة', async () => {
    const upsert = vi.fn();
    const service = new AssignmentsService(
      {
        assignment: { findFirst: vi.fn().mockResolvedValue({ id: 'assignment-1', courseId: 'course-1', title: 'Project' }) },
        assignmentSubmission: {
          findUnique: vi.fn().mockResolvedValue({ status: 'GRADED' }),
          upsert,
        },
      } as never,
      {} as never, {} as never,
      { ensureStudentCourseEnrollment: vi.fn() } as never,
      {} as never, {} as never,
    );

    await expect(
      service.submit('student-1', 'assignment-1', { content: 'again' }),
    ).rejects.toThrow(/قُيّمت/);
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe('AssignmentsService.listForCourse', () => {
  const build = () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const service = new AssignmentsService(
      { assignment: { findMany } } as never,
      {} as never, {} as never,
      { ensureCanAccessCourse: vi.fn() } as never,
      {} as never, {} as never,
    );
    return { service, findMany };
  };

  it('يُرفق عدد التسليمات للمرشد', async () => {
    const { service, findMany } = build();
    await service.listForCourse('course-1', { id: 'm', role: 'MENTOR' } as never);
    expect(findMany.mock.calls[0]![0]).toHaveProperty('include._count');
  });

  it('لا يكشف للطالب نشاط زملائه', async () => {
    const { service, findMany } = build();
    await service.listForCourse('course-1', { id: 's', role: 'STUDENT' } as never);
    expect(findMany.mock.calls[0]![0]).not.toHaveProperty('include');
  });
});

describe('AssignmentsService management and review', () => {
  it('rejects a lesson from another course when creating an assignment', async () => {
    const service = new AssignmentsService(
      { course: { findFirst: vi.fn().mockResolvedValue({ id: 'course-1' }) }, lesson: { findFirst: vi.fn().mockResolvedValue(null) }, assignment: { create: vi.fn() } } as never,
      {} as never, {} as never,
      { ensureCanManageCourse: vi.fn() } as never,
      {} as never, {} as never,
    );
    await expect(service.create({ courseId: 'course-1', lessonId: 'lesson-2', title: 'Task', maxScore: 100, kind: 'HOMEWORK', isRequired: false }, { id: 'mentor-1' } as never)).rejects.toThrow(/الدرس/);
  });

  it('rejects a score above this assignment maxScore', async () => {
    const service = new AssignmentsService(
      { assignmentSubmission: { findUnique: vi.fn().mockResolvedValue({ id: 'submission-1', studentId: 'student-1', assignment: { title: 'Task', maxScore: 250 } }), update: vi.fn() } } as never,
      {} as never, {} as never,
      { ensureCanReviewSubmission: vi.fn() } as never,
      {} as never, {} as never,
    );
    await expect(service.review({ id: 'mentor-1', role: 'MENTOR' } as never, 'submission-1', { score: 251, status: 'GRADED' })).rejects.toThrow(/250/);
  });
});

describe('explicit final project acceptance', () => {
  function projectReview(supervised = true) {
    const update = vi.fn().mockResolvedValue({ id: 'sub' });
    const prisma = {
      assignmentSubmission: { findUnique: vi.fn().mockResolvedValue({ studentId: 'student', assignment: { kind: 'PROJECT', maxScore: 100, title: 'Final', courseId: 'course' } }), update },
      enrollment: { findFirst: vi.fn().mockResolvedValue(supervised ? { id: 'enrollment' } : null), findMany: vi.fn().mockResolvedValue([{ id: 'enrollment' }]) },
    };
    const dispatch = vi.fn().mockResolvedValue(undefined);
    const service = new AssignmentsService(prisma as never, { create: vi.fn().mockResolvedValue({}) } as never, { emitToUser: vi.fn() } as never, { ensureCanReviewSubmission: vi.fn() } as never, { dispatch: vi.fn().mockResolvedValue(undefined) } as never, { dispatch } as never);
    return { service, update, dispatch };
  }
  it('numeric full marks alone cannot pass a final project', async () => {
    const { service, update } = projectReview();
    await expect(service.review({ id: 'mentor', role: 'MENTOR' } as never, 'sub', { score: 100, status: 'GRADED' })).rejects.toThrow('اختر اجتياز');
    expect(update).not.toHaveBeenCalled();
  });
  it('a mentor assigned elsewhere cannot approve this course project', async () => {
    const { service, update } = projectReview(false);
    await expect(service.review({ id: 'mentor', role: 'MENTOR' } as never, 'sub', { score: 100, status: 'GRADED', certificatePassed: true })).rejects.toThrow('لا يمكنك اعتماد');
    expect(update).not.toHaveBeenCalled();
  });
  it('records explicit acceptance and rechecks graduation', async () => {
    const { service, update, dispatch } = projectReview();
    await service.review({ id: 'mentor', role: 'MENTOR' } as never, 'sub', { score: 70, status: 'GRADED', certificatePassed: true });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ certificatePassed: true }) }));
    expect(dispatch).toHaveBeenCalledWith({ enrollmentId: 'enrollment', studentId: 'student', courseId: 'course' });
  });
});
