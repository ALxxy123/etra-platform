import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { EnrollmentsService } from './enrollments.service';

function serviceWithPrisma(prisma: unknown) {
  return new EnrollmentsService(
    prisma as never,
    { create: vi.fn() } as never,
    { emitToUser: vi.fn() } as never,
    { dispatch: vi.fn() } as never,
    // سجلّ المعسكر: الدورة العادية لا تمسّه، والمعسكر يُختبر في اختباراته.
    {
      addStudentToCourseSessions: vi.fn().mockResolvedValue(0),
      removeStudentFromCourseSessions: vi.fn().mockResolvedValue(0),
      syncQuietly: vi.fn().mockImplementation((_label, run) => run()),
    } as never,
    // مُرسِل الأوسمة — يُبثّ إليه عند الإتمام وحده
    { dispatch: vi.fn().mockResolvedValue(undefined) } as never,
    // رسائل الرحلة — جدولتها لا تمسّ نتيجة التسجيل
    { mode: 'live', enrollmentActivated: vi.fn().mockResolvedValue(undefined) } as never,
    // تنبيه الفريق — إخبارٌ بعد التسجيل، لا يمسّ نتيجته
    { enrollmentActivated: vi.fn().mockResolvedValue(undefined) } as never,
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

    await expect(
      service.enroll('student-1', 'course-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects direct enrollment into an unpublished course', async () => {
    const service = serviceWithPrisma({
      course: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    });

    await expect(
      service.enroll('student-1', 'course-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('EnrollmentsService.enrollAfterPayment', () => {
  const POLICY = 'bootcamp-two-calendar-months-v1';

  it('لا تمدّد التسوية المكرّرة نافذة انتهت، ولا تفتحها إعادة الوصول', async () => {
    const existing = {
      id: 'old',
      status: 'CANCELLED',
      expiresAt: new Date('2020-01-01'),
      accessStartsAt: new Date('2019-11-01'),
      accessPolicyVersion: POLICY,
    };
    const update = vi.fn(async ({ data }) => ({ ...existing, ...data }));
    const service = serviceWithPrisma({
      course: { findFirst: vi.fn().mockResolvedValue({ id: 'course', status: 'PUBLISHED' }) },
      enrollment: {
        findUnique: vi.fn().mockResolvedValue(existing),
        findFirst: vi.fn().mockResolvedValue(existing),
        update,
      },
    });

    const result = await service.enrollAfterPayment('s', 'course');
    expect(result.expiresAt).toEqual(existing.expiresAt);
    expect(result.accessStartsAt).toEqual(existing.accessStartsAt);
    for (const [call] of update.mock.calls) {
      expect(call.data).not.toHaveProperty('expiresAt');
      expect(call.data).not.toHaveProperty('accessStartsAt');
    }
    await expect(service.restoreAccess('s', 'course')).rejects.toThrow('انتهت مدة');
    await expect(service.hasLiveEnrollment('s', 'course')).rejects.toThrow('انتهت مدة');
  });

  it('لا يعيد المسجّل المجاني تسجيلاً انتهت مدته', async () => {
    const service = serviceWithPrisma({
      course: {
        findFirst: vi.fn().mockResolvedValue({ id: 'c', status: 'PUBLISHED', isFree: true, price: 0 }),
      },
      enrollment: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'e',
          status: 'COMPLETED',
          expiresAt: new Date('2020-01-01'),
          accessPolicyVersion: POLICY,
        }),
      },
    });
    await expect(service.enroll('s', 'c')).rejects.toThrow('انتهت مدة');
  });

  it('تسوية الدفع لا ترمي لجدول متعارض — المال أُخذ', async () => {
    const create = vi.fn(async ({ data }) => ({ id: 'new', ...data }));
    const service = serviceWithPrisma({
      course: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'c',
          status: 'PUBLISHED',
          deliveryMode: 'LIVE',
          startsAt: new Date('2030-01-01'),
          endsAt: new Date('2031-01-01'),
        }),
      },
      enrollment: { findUnique: vi.fn().mockResolvedValue(null), create },
    });
    const enrollment = await service.enrollAfterPayment('s', 'c');
    expect(enrollment.accessStartsAt).toEqual(new Date('2030-01-01'));
  });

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
    // تسجيل قديم مُلغى بلا نافذة: التفعيل الجديد يدخل السياسة الحالية.
    expect(update).toHaveBeenCalledWith({
      where: { id: 'enrollment-1' },
      data: {
        status: 'ACTIVE',
        activeGrantId: null,
        deletedAt: null,
        mentorId: undefined,
        accessStartsAt: expect.any(Date),
        expiresAt: expect.any(Date),
        accessPolicyVersion: POLICY,
        welcomePending: true,
      },
    });
  });

  it('reuses a live enrollment when payment settlement is retried', async () => {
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
    ).resolves.toMatchObject({ id: 'enrollment-1', progressPercent: 10 });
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

/**
 * `mentorId` على التسجيل هو ما يفتح ثلاثة حرّاس: مراسلة المرشد
 * (`chat-access`)، وتقييمه للتسليم (`course-access::ensureCanReviewSubmission`)،
 * وإشعاره عند التسليم. وكان يُترك فارغاً دائماً فتُعطَّل الثلاثة معاً.
 */
describe('EnrollmentsService — مرشد التسجيل', () => {
  const bootcamp = {
    id: 'course-1',
    title: 'معسكر الشبكات',
    isFree: false,
    price: 900,
    status: 'PUBLISHED',
    kind: 'BOOTCAMP',
    mentorId: 'mentor-9',
  };

  it('ينسخ مرشد الدورة إلى التسجيل الجديد', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'enr-1' });
    const service = serviceWithPrisma({
      course: { findFirst: vi.fn().mockResolvedValue(bootcamp) },
      enrollment: { findUnique: vi.fn().mockResolvedValue(null), create },
    });

    await service.enrollAfterPayment('student-1', 'course-1');

    expect(create).toHaveBeenCalledWith({
      data: {
        studentId: 'student-1',
        courseId: 'course-1',
        status: 'ACTIVE',
        mentorId: 'mentor-9',
        accessStartsAt: expect.any(Date),
        expiresAt: expect.any(Date),
        accessPolicyVersion: 'bootcamp-two-calendar-months-v1',
        welcomePending: true,
      },
    });
  });

  it('لا يمحو مرشداً مُسنَداً يدوياً حين تكون الدورة بلا مرشد', async () => {
    const update = vi.fn().mockResolvedValue({ id: 'enr-1' });
    const service = serviceWithPrisma({
      course: {
        findFirst: vi.fn().mockResolvedValue({ ...bootcamp, mentorId: null }),
      },
      enrollment: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'enr-1',
          status: 'CANCELLED',
          deletedAt: null,
          mentorId: 'mentor-manual',
        }),
        update,
      },
    });

    await service.enrollAfterPayment('student-1', 'course-1');

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ mentorId: 'mentor-manual' }),
      }),
    );
  });
});

describe('roster failure boundaries', () => {
  function setup() {
    const roster = {
      addStudentToCourseSessions: vi
        .fn()
        .mockRejectedValue(new Error('roster unavailable')),
      removeStudentFromCourseSessions: vi
        .fn()
        .mockRejectedValue(new Error('roster unavailable')),
      syncQuietly: vi.fn(async (_label, run) => {
        try {
          await run();
        } catch {
          /* logged by the real roster service */
        }
      }),
    };
    const prisma = {
      course: {
        findFirst: vi
          .fn()
          .mockResolvedValue({
            id: 'c',
            kind: 'BOOTCAMP',
            isFree: true,
            price: 0,
            title: 'Free',
          }),
      },
      enrollment: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'e' }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const service = new EnrollmentsService(
      prisma as never,
      { create: vi.fn() } as never,
      { emitToUser: vi.fn() } as never,
      {} as never,
      roster as never,
      {} as never,
      { enrollmentActivated: vi.fn().mockResolvedValue(undefined) } as never,
      { enrollmentActivated: vi.fn().mockResolvedValue(undefined) } as never,
    );
    return { service, prisma, roster };
  }
  it('keeps a successful free enrollment response after a roster failure', async () => {
    const { service, prisma, roster } = setup();
    await expect(service.enroll('s', 'c')).resolves.toEqual({ id: 'e' });
    expect(prisma.enrollment.create).toHaveBeenCalledOnce();
    expect(roster.addStudentToCourseSessions).toHaveBeenCalledOnce();
  });
  it('propagates paid enrollment failure for durable reconciliation', async () => {
    await expect(setup().service.enrollAfterPayment('s', 'c')).rejects.toThrow(
      'roster unavailable',
    );
  });
  it('keeps admin revocation successful but propagates refund synchronization failures', async () => {
    const { service } = setup();
    await expect(
      service.revokeAccess('s', 'c', 'admin'),
    ).resolves.toBeUndefined();
    await expect(service.revokeAfterRefund('s', 'c')).rejects.toThrow(
      'roster unavailable',
    );
  });
});
