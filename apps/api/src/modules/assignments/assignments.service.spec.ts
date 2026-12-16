import { ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AssignmentsService } from './assignments.service';

/** خمس تبعيات: Prisma، الإشعارات، البثّ الحيّ، صلاحيات الدورة، موزّع الشهادة. */
function build(
  prisma: Record<string, unknown>,
  deps: {
    notify?: ReturnType<typeof vi.fn>;
    emit?: ReturnType<typeof vi.fn>;
    access?: Record<string, unknown>;
    dispatch?: ReturnType<typeof vi.fn>;
  } = {},
) {
  return new AssignmentsService(
    prisma as never,
    { create: deps.notify ?? vi.fn().mockResolvedValue({}) } as never,
    { emitToUser: deps.emit ?? vi.fn() } as never,
    (deps.access ?? { ensureStudentCourseEnrollment: vi.fn() }) as never,
    { dispatch: deps.dispatch ?? vi.fn().mockResolvedValue(undefined) } as never,
  );
}

/** صفّ تسليم كامل كما تعيده Prisma بعد هجرة السجلّ. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'submission-1',
    assignmentId: 'assignment-1',
    studentId: 'student-1',
    content: 'old answer',
    fileUrl: 'https://example.com/v1.pdf',
    status: 'RETURNED',
    score: 60,
    feedback: 'عدّل الألوان',
    certificatePassed: false,
    reviewedById: 'mentor-1',
    submittedAt: new Date('2026-12-01T10:00:00Z'),
    reviewedAt: new Date('2026-12-02T10:00:00Z'),
    version: 3,
    attempt: 1,
    reopenReason: 'الشعار غير واضح',
    reopenInstructions: null,
    reopenedAt: new Date('2026-12-03T10:00:00Z'),
    reopenedById: 'mentor-1',
    resubmitDueAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

/** معاملة وهمية: `tx` هو نفسه كائن Prisma المزيّف. */
function withTx<T extends Record<string, unknown>>(prisma: T) {
  return { ...prisma, $transaction: (fn: (tx: T) => unknown) => fn(prisma) };
}

it('يبني طابور المرشد من النطاق الموحّد بالزوج (طالب، دورة) كاملاً', async () => {
  const findMany = vi.fn().mockResolvedValue([]);
  const prisma = {
    enrollment: {
      findMany: vi
        .fn()
        .mockResolvedValue([{ studentId: 'student-a', courseId: 'course-a' }]),
    },
    mentorStudent: { findMany: vi.fn().mockResolvedValue([]) },
    assignmentSubmission: { findMany, count: vi.fn().mockResolvedValue(0) },
    $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
  };
  await build(prisma).listPendingForMentor('individual-mentor');
  const where = findMany.mock.calls[0]?.[0].where;
  expect(where.AND[0]).toEqual({ status: 'SUBMITTED' });
  expect(where.AND[1].OR).toContainEqual({
    studentId: { in: ['student-a'] },
    assignment: { courseId: 'course-a', deletedAt: null },
  });
});

describe('AssignmentsService.submit', () => {
  it('rejects submissions from students not enrolled in the assignment course', async () => {
    const service = build(
      {
        assignment: {
          findFirst: vi.fn().mockResolvedValue({ id: 'assignment-1', courseId: 'course-1', title: 'Assignment' }),
        },
      },
      {
        access: {
          ensureStudentCourseEnrollment: vi
            .fn()
            .mockRejectedValue(new ForbiddenException('not enrolled')),
        },
      },
    );
    await expect(
      service.submit('student-1', 'assignment-1', { content: 'answer' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('يصفّر المراجعة ويحفظ النسخة السابقة في السجلّ ويزيد رقم النسخة', async () => {
    const previous = row();
    const saved = row({
      status: 'SUBMITTED',
      content: 'new answer',
      fileUrl: null,
      score: null,
      feedback: null,
      certificatePassed: null,
      reviewedById: null,
      reviewedAt: null,
      reopenReason: null,
      attempt: 2,
      version: 4,
    });
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const event = vi.fn().mockResolvedValue({});
    const notify = vi.fn().mockRejectedValue(new Error('notification offline'));
    const emit = vi.fn();
    const prisma = withTx({
      assignment: { findFirst: vi.fn().mockResolvedValue({ id: 'assignment-1', courseId: 'course-1', title: 'Project' }) },
      enrollment: { findFirst: vi.fn().mockResolvedValue({ id: 'enrollment-1', mentorId: null }) },
      course: { findUnique: vi.fn().mockResolvedValue({ mentorId: 'course-mentor' }) },
      assignmentSubmission: {
        findUnique: vi.fn().mockResolvedValue(previous),
        updateMany,
        findUniqueOrThrow: vi.fn().mockResolvedValue(saved),
      },
      assignmentSubmissionEvent: { create: event },
    });
    const service = build(prisma, { notify, emit });

    await expect(
      service.submit('student-1', 'assignment-1', { content: 'new answer' }),
    ).resolves.toBe(saved);

    // الكتابة مشروطة بنسخة الصفّ التي قُرئت — لا دهس صامت.
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'submission-1', version: 3 },
      data: expect.objectContaining({
        content: 'new answer',
        fileUrl: null,
        score: null,
        feedback: null,
        reviewedById: null,
        reviewedAt: null,
        reopenReason: null,
        attempt: { increment: 1 },
        version: { increment: 1 },
      }),
    });
    const logged = event.mock.calls[0]![0].data;
    expect(logged.type).toBe('RESUBMITTED');
    expect(logged.actorRole).toBe('STUDENT');
    // النسخة السابقة وتقييمها محفوظان بالكامل.
    expect(logged.before).toMatchObject({
      content: 'old answer',
      fileUrl: 'https://example.com/v1.pdf',
      score: 60,
      feedback: 'عدّل الألوان',
    });
    expect(logged.metadata).toMatchObject({ afterReopen: true });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'course-mentor', title: 'نسخة معدّلة من تسليم' }),
    );
    expect(emit).toHaveBeenCalledWith('course-mentor', expect.any(String), expect.any(Object));
  });

  it('يرفض بـ409 إن تغيّر الصفّ بين القراءة والكتابة (تقييمٌ متزامن)', async () => {
    const prisma = withTx({
      assignment: { findFirst: vi.fn().mockResolvedValue({ id: 'assignment-1', courseId: 'course-1', title: 'Project' }) },
      assignmentSubmission: {
        findUnique: vi.fn().mockResolvedValue(row({ status: 'SUBMITTED' })),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      assignmentSubmissionEvent: { create: vi.fn() },
    });
    await expect(
      build(prisma).submit('student-1', 'assignment-1', { content: 'x' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('dispatches certificate issuance after the first required submission', async () => {
    const dispatch = vi.fn().mockRejectedValue(new Error('queue offline'));
    const created = row({ status: 'SUBMITTED', attempt: 1, version: 0, reopenedAt: null });
    const event = vi.fn().mockResolvedValue({});
    const prisma = withTx({
      assignment: { findFirst: vi.fn().mockResolvedValue({ id: 'assignment-1', courseId: 'course-1', title: 'Project', isRequired: true }) },
      enrollment: { findFirst: vi.fn().mockResolvedValue({ id: 'enrollment-1', mentorId: null }) },
      course: { findUnique: vi.fn().mockResolvedValue({ mentorId: null }) },
      assignmentSubmission: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(created),
      },
      assignmentSubmissionEvent: { create: event },
    });
    await expect(
      build(prisma, { dispatch }).submit('student-1', 'assignment-1', { content: 'done' }),
    ).resolves.toBe(created);
    expect(event.mock.calls[0]![0].data).toMatchObject({ type: 'SUBMITTED', fromStatus: null });
    expect(dispatch).toHaveBeenCalledWith({ enrollmentId: 'enrollment-1', studentId: 'student-1', courseId: 'course-1' });
  });
});

describe('AssignmentsService — قفل ما قُيّم نهائياً', () => {
  it('يرفض إعادة التسليم بعد التقييم النهائي ولا يمسّ الدرجة', async () => {
    const updateMany = vi.fn();
    const prisma = withTx({
      assignment: { findFirst: vi.fn().mockResolvedValue({ id: 'assignment-1', courseId: 'course-1', title: 'Project' }) },
      assignmentSubmission: {
        findUnique: vi.fn().mockResolvedValue(row({ status: 'GRADED' })),
        updateMany,
      },
    });
    await expect(
      build(prisma).submit('student-1', 'assignment-1', { content: 'again' }),
    ).rejects.toThrow(/قُيّمت/);
    expect(updateMany).not.toHaveBeenCalled();
  });
});

describe('AssignmentsService.listForCourse', () => {
  const setup = () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const service = build(
      { assignment: { findMany } },
      { access: { ensureCanAccessCourse: vi.fn() } },
    );
    return { service, findMany };
  };

  it('يُرفق عدد التسليمات للمرشد', async () => {
    const { service, findMany } = setup();
    await service.listForCourse('course-1', { id: 'm', role: 'MENTOR' } as never);
    expect(findMany.mock.calls[0]![0]).toHaveProperty('include._count');
  });

  it('لا يكشف للطالب نشاط زملائه', async () => {
    const { service, findMany } = setup();
    await service.listForCourse('course-1', { id: 's', role: 'STUDENT' } as never);
    expect(findMany.mock.calls[0]![0]).not.toHaveProperty('include');
  });
});

describe('AssignmentsService management', () => {
  it('rejects a lesson from another course when creating an assignment', async () => {
    const service = build(
      { course: { findFirst: vi.fn().mockResolvedValue({ id: 'course-1' }) }, lesson: { findFirst: vi.fn().mockResolvedValue(null) }, assignment: { create: vi.fn() } },
      { access: { ensureCanManageCourse: vi.fn() } },
    );
    await expect(service.create({ courseId: 'course-1', lessonId: 'lesson-2', title: 'Task', maxScore: 100, kind: 'HOMEWORK', isRequired: false }, { id: 'mentor-1' } as never)).rejects.toThrow(/الدرس/);
  });
});
