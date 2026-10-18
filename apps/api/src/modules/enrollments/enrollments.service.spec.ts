import { BadRequestException, NotFoundException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnrollmentsService } from './enrollments.service';

/**
 * Enrollment writes run inside an interactive transaction under the
 * course-access lock (F-03). The fake client runs that callback against
 * itself; array transactions keep their previous behaviour.
 */
function withTransactions(prisma: unknown) {
  const db = prisma as Record<string, unknown>;
  const batch = db.$transaction as ((queries: unknown) => unknown) | undefined;
  db.$transaction = vi.fn(async (arg: unknown) =>
    typeof arg === 'function'
      ? (arg as (tx: unknown) => unknown)(db)
      : batch
        ? batch(arg)
        : Promise.all(arg as Promise<unknown>[]),
  );
  db.$executeRaw ??= vi.fn().mockResolvedValue(1);
  return db;
}

function serviceWithPrisma(prisma: unknown) {
  return new EnrollmentsService(
    withTransactions(prisma) as never,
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

  it('preserves the grant when a pending purchase settles after the grant', async () => {
    const existing = {
      id: 'enrollment-1',
      status: 'ACTIVE',
      deletedAt: null,
      expiresAt: null,
      activeGrantId: 'scholarship',
      progressPercent: 10,
    };
    const update = vi.fn();
    const service = serviceWithPrisma({
      course: { findFirst: vi.fn().mockResolvedValue(freeCourse) },
      enrollment: { findUnique: vi.fn().mockResolvedValue(existing), update },
    });

    await expect(service.enrollAfterPayment('student-1', 'course-1'))
      .resolves.toMatchObject({ activeGrantId: 'scholarship', progressPercent: 10 });
    expect(update).not.toHaveBeenCalled();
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
      lessonProgress: {
        findUnique: vi.fn().mockResolvedValue({
          status: 'IN_PROGRESS',
          watchedSeconds: 0,
          createdAt: new Date(Date.now() - 3_600_000),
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
  /**
   * ⚠️ ثغرة مُصلَحة: مدة المشاهدة كانت رقماً يرسله المتصفح وحده — طلبٌ واحد
   * بـ`watchedSeconds` كبير (أو سحب شريط الفيديو إلى آخره) يُكمل الدرس،
   * ومعسكرٌ كامل بطلبات متتالية يُصدر شهادة لم يُشاهَد منها شيء.
   * الخادم يسجّل الآن لحظة فتح الدرس، ولا يصدّق مشاهدةً أطول مما مرّ منذها
   * (بسماح لسرعة تشغيل ٢×).
   */
  describe('مدة المشاهدة يحكم بها الخادم', () => {
    const DURATION = 600;
    function build(progressRow: unknown, now = Date.now(), total = 10, done = 1) {
      const upsert = vi.fn().mockResolvedValue({});
      const service = serviceWithPrisma({
        lesson: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'lesson-1',
            durationSeconds: DURATION,
            deletedAt: null,
            module: { courseId: 'course-1', deletedAt: null },
          }),
          count: vi.fn().mockResolvedValue(total),
        },
        enrollment: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'enrollment-1',
            status: 'ACTIVE',
            progressPercent: 0,
            deletedAt: null,
            expiresAt: null,
            course: { kind: 'BOOTCAMP', status: 'PUBLISHED', deletedAt: null },
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        lessonProgress: {
          findUnique: vi.fn().mockResolvedValue(progressRow),
          upsert,
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          count: vi.fn().mockResolvedValue(done),
        },
        $transaction: vi.fn(async (queries: Promise<unknown>[]) => Promise.all(queries)),
      });
      vi.setSystemTime(now);
      return { service, upsert };
    }
    const complete = { lessonId: 'lesson-1', watchedSeconds: DURATION, completed: true };
    const secondsAgo = (s: number) => ({
      status: 'IN_PROGRESS',
      watchedSeconds: 0,
      createdAt: new Date(Date.now() - s * 1000),
    });

    afterEach(() => vi.useRealTimers());
    beforeEach(() => vi.useFakeTimers());

    it('لا يمحو طلب قديم مدة مشاهدة محفوظة', async () => {
      const { service, upsert } = build({ ...secondsAgo(600), watchedSeconds: 300 });
      await service.updateLessonProgress('student-1', { lessonId: 'lesson-1', watchedSeconds: 0, completed: false });
      expect(upsert.mock.calls[0]![0].create.watchedSeconds).toBe(300);
      expect(upsert.mock.calls[0]![0].update).not.toHaveProperty('watchedSeconds');
    });

    it('لا يكمل المعسكر بتقريب ٢٠٠ من ٢٠١ درس إلى مئة بالمئة', async () => {
      const { service } = build(secondsAgo(600), Date.now(), 201, 200);
      await expect(service.updateLessonProgress('student-1', complete)).resolves.toEqual({
        progressPercent: 99, completed: false,
      });
    });

    it('يرفض الإكمال بلا فتحٍ مسجَّل للدرس', async () => {
      const { service } = build(null);
      await expect(service.updateLessonProgress('student-1', complete)).rejects.toThrow(
        'ابدأ مشاهدة الدرس',
      );
    });

    it('يرفض الإكمال بعد ثوانٍ من الفتح مهما ادّعى المتصفح', async () => {
      const { service } = build(secondsAgo(10));
      await expect(service.updateLessonProgress('student-1', complete)).rejects.toThrow(
        'لم يتم استيفاء مدة مشاهدة الدرس',
      );
    });

    it('يقبل الإكمال بعد زمنٍ يكفي المشاهدة بسرعة ٢×', async () => {
      const { service, upsert } = build(secondsAgo(Math.ceil(DURATION * 0.9) / 2));
      await expect(
        service.updateLessonProgress('student-1', complete),
      ).resolves.toMatchObject({ progressPercent: 10 });
      expect(upsert.mock.calls[0]![0].update.status).toBe('COMPLETED');
    });

    it('يسجّل الفتح بمشاهدةٍ لا تتجاوز ما يمكن أن يكون شوهد', async () => {
      const { service, upsert } = build(null);
      await service.updateLessonProgress('student-1', {
        lessonId: 'lesson-1',
        watchedSeconds: 5000,
        completed: false,
      });
      expect(upsert.mock.calls[0]![0].create.watchedSeconds).toBeLessThanOrEqual(60);
    });

    it('درسٌ مكتمل أصلاً لا يُعاد فحصه', async () => {
      const { service } = build({ ...secondsAgo(1), status: 'COMPLETED', watchedSeconds: DURATION });
      await expect(service.updateLessonProgress('student-1', complete)).resolves.toBeDefined();
    });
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
      // F-03: the refund revocation checks every other access source first.
      payment: { findFirst: vi.fn().mockResolvedValue(null) },
      accessGrant: { findFirst: vi.fn().mockResolvedValue(null) },
      $executeRaw: vi.fn().mockResolvedValue(1),
    };
    Object.assign(prisma.course, {
      // The refund sync test needs a PAID course: a free course retains access.
      findUnique: vi.fn().mockResolvedValue({ isFree: false, price: 100, deletedAt: null }),
    });
    Object.assign(prisma, {
      $transaction: vi.fn(async (work: (tx: unknown) => unknown) => work(prisma)),
    });
    const service = new EnrollmentsService(
      prisma as never,
      { create: vi.fn() } as never,
      { emitToUser: vi.fn() } as never,
      {} as never,
      roster as never,
      {} as never,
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
    await expect(service.revokeAfterRefund('s', 'c', 'payment-1')).rejects.toThrow(
      'roster unavailable',
    );
  });
});

describe('EnrollmentsService.listMine — المعسكر المحذوف', () => {
  it('يبقى في القائمة بتاريخ إزالته وبلا وصول', async () => {
    const removedAt = new Date('2026-10-01T10:00:00Z');
    const base = {
      status: 'ACTIVE',
      progressPercent: 40,
      accessStartsAt: null,
      expiresAt: null,
      accessPolicyVersion: null,
    };
    const service = serviceWithPrisma({
      enrollment: {
        findMany: vi.fn().mockResolvedValue([
          { ...base, id: 'e1', courseId: 'c1', course: { title: 'قائم', deletedAt: null } },
          { ...base, id: 'e2', courseId: 'c2', course: { title: 'محذوف', deletedAt: removedAt } },
        ]),
      },
    });

    const [live, removed] = await service.listMine('student-1');

    expect(live).toMatchObject({ hasAccess: true, courseRemovedAt: null });
    expect(removed).toMatchObject({ hasAccess: false, courseRemovedAt: removedAt });
    // الحقل يُنقل إلى مستوى التسجيل لا يُكرَّر داخل الدورة.
    expect(removed!.course).toEqual({ title: 'محذوف' });
  });
});
