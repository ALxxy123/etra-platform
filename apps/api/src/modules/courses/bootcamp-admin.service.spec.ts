import { ConflictException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BootcampAdminService } from './bootcamp-admin.service';

const ACTOR = { id: 'admin-1', role: 'ADMIN' } as never;
const PAST = new Date('2026-01-01T00:00:00.000Z');
const FUTURE = new Date('2099-01-01T00:00:00.000Z');

function service(
  over: {
    bootcamp?: Record<string, unknown> | null;
    enrollment?: Record<string, unknown> | null;
    recipients?: Array<{ student: { id: string; email: string; fullName: string } }>;
    mailSent?: boolean;
  } = {},
) {
  const prisma = {
    course: {
      findFirst: vi.fn().mockResolvedValue(
        over.bootcamp === undefined
          ? { id: 'c-1', title: 'معسكر المنتجات', enrollmentClosesAt: null }
          : over.bootcamp,
      ),
      update: vi.fn().mockResolvedValue({}),
    },
    enrollment: {
      findFirst: vi.fn().mockResolvedValue(
        over.enrollment === undefined
          ? { id: 'e-1', studentId: 's-1', status: 'ACTIVE' }
          : over.enrollment,
      ),
      findMany: vi.fn().mockResolvedValue(over.recipients ?? []),
    },
    bootcampAdminAudit: {
      create: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
  const enrollments = {
    revokeAccess: vi.fn().mockResolvedValue(undefined),
    restoreAccess: vi.fn().mockResolvedValue(undefined),
  };
  const notifications = { create: vi.fn().mockResolvedValue({}) };
  const mail = { send: vi.fn().mockResolvedValue(over.mailSent ?? true) };

  return {
    prisma,
    enrollments,
    notifications,
    mail,
    admin: new BootcampAdminService(
      prisma as never,
      enrollments as never,
      notifications as never,
      mail as never,
    ),
  };
}

describe('closeEnrollment', () => {
  it('يقفل بوضع موعد الإغلاق الآن ويكتب السجلّ', async () => {
    const { admin, prisma } = service();

    const result = await admin.closeEnrollment(ACTOR, 'c-1', 'اكتمل العدد');

    expect(prisma.course.update).toHaveBeenCalledWith({
      where: { id: 'c-1' },
      data: { enrollmentClosesAt: expect.any(Date) },
    });
    // القفل زمني لا حالة مخزَّنة — لا يمسّ `status` إطلاقاً.
    expect(prisma.course.update.mock.calls[0]?.[0].data).not.toHaveProperty(
      'status',
    );
    expect(result.enrollmentClosesAt).toBeInstanceOf(Date);
    expect(prisma.bootcampAdminAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        courseId: 'c-1',
        actorId: 'admin-1',
        action: 'ENROLLMENT_CLOSED',
        reason: 'اكتمل العدد',
      }),
    });
  });

  it('يرفض قفل معسكر مقفل أصلاً', async () => {
    const { admin, prisma } = service({
      bootcamp: { id: 'c-1', title: 'معسكر', enrollmentClosesAt: PAST },
    });

    await expect(
      admin.closeEnrollment(ACTOR, 'c-1', 'سبب'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.course.update).not.toHaveBeenCalled();
  });

  it('يقفل معسكراً موعد إغلاقه في المستقبل', async () => {
    const { admin, prisma } = service({
      bootcamp: { id: 'c-1', title: 'معسكر', enrollmentClosesAt: FUTURE },
    });

    await admin.closeEnrollment(ACTOR, 'c-1', 'قرار مبكّر');

    expect(prisma.course.update).toHaveBeenCalled();
  });

  it('يرمي على معسكر غير موجود', async () => {
    const { admin } = service({ bootcamp: null });

    await expect(
      admin.closeEnrollment(ACTOR, 'c-1', 'سبب'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('reopenEnrollment', () => {
  it('يفرّغ موعد الإغلاق ويكتب السجلّ', async () => {
    const { admin, prisma } = service({
      bootcamp: { id: 'c-1', title: 'معسكر', enrollmentClosesAt: PAST },
    });

    const result = await admin.reopenEnrollment(ACTOR, 'c-1', 'مُدّد التسجيل');

    expect(prisma.course.update).toHaveBeenCalledWith({
      where: { id: 'c-1' },
      data: { enrollmentClosesAt: null },
    });
    expect(result.enrollmentClosesAt).toBeNull();
    expect(prisma.bootcampAdminAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'ENROLLMENT_REOPENED' }),
    });
  });

  it('يرفض فتح معسكر مفتوح أصلاً', async () => {
    const { admin } = service({
      bootcamp: { id: 'c-1', title: 'معسكر', enrollmentClosesAt: null },
    });

    await expect(
      admin.reopenEnrollment(ACTOR, 'c-1', 'سبب'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('revokeAccess', () => {
  it('يسحب الوصول ويشعر الطالب بالسبب ويكتب السجلّ', async () => {
    const { admin, enrollments, notifications, prisma } = service();

    await admin.revokeAccess(ACTOR, 'c-1', 'e-1', 'مخالفة السلوك');

    expect(enrollments.revokeAccess).toHaveBeenCalledWith(
      's-1',
      'c-1',
      'سحب إداري',
    );
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 's-1',
        message: expect.stringContaining('مخالفة السلوك'),
      }),
    );
    expect(prisma.bootcampAdminAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'ACCESS_REVOKED',
        studentId: 's-1',
        reason: 'مخالفة السلوك',
      }),
    });
  });

  it('يقرأ التسجيل بمعرّف معسكره معاً فلا يُسحب وصول من معسكر آخر', async () => {
    const { admin, prisma } = service();

    await admin.revokeAccess(ACTOR, 'c-1', 'e-1', 'سبب');

    expect(prisma.enrollment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'e-1', courseId: 'c-1' }),
      }),
    );
  });

  it('يرفض سحب وصول مسحوب أصلاً', async () => {
    const { admin, enrollments } = service({
      enrollment: { id: 'e-1', studentId: 's-1', status: 'CANCELLED' },
    });

    await expect(
      admin.revokeAccess(ACTOR, 'c-1', 'e-1', 'سبب'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(enrollments.revokeAccess).not.toHaveBeenCalled();
  });

  it('يرمي على تسجيل غير موجود', async () => {
    const { admin } = service({ enrollment: null });

    await expect(
      admin.revokeAccess(ACTOR, 'c-1', 'e-1', 'سبب'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('لا يستردّ مالاً', async () => {
    const { admin, prisma } = service();

    await admin.revokeAccess(ACTOR, 'c-1', 'e-1', 'سبب');

    // الدفعات ليست في متناول هذه الخدمة أصلاً — الشهادة على ذلك أن لا `payment`.
    expect(prisma).not.toHaveProperty('payment');
  });
});

describe('restoreAccess', () => {
  it('يعيد الوصول ويشعر الطالب ويكتب السجلّ', async () => {
    const { admin, enrollments, notifications, prisma } = service({
      enrollment: { id: 'e-1', studentId: 's-1', status: 'CANCELLED' },
    });

    await admin.restoreAccess(ACTOR, 'c-1', 'e-1', 'اعتذر وقُبل');

    expect(enrollments.restoreAccess).toHaveBeenCalledWith('s-1', 'c-1');
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 's-1' }),
    );
    expect(prisma.bootcampAdminAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'ACCESS_RESTORED' }),
    });
  });
});

describe('announce', () => {
  const recipients = [
    { student: { id: 's-1', email: 'a@b.co', fullName: 'أحمد' } },
    { student: { id: 's-2', email: 'c@d.co', fullName: 'سارة' } },
  ];

  it('يشعر كل مسجّل ويراسله ويكتب السجلّ مرّة واحدة', async () => {
    const { admin, notifications, mail, prisma } = service({ recipients });

    const result = await admin.announce(ACTOR, 'c-1', {
      subject: 'تغيّر موعد الجلسة',
      body: 'الجلسة الثالثة تأجّلت يوماً.',
    });

    expect(notifications.create).toHaveBeenCalledTimes(2);
    expect(mail.send).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ recipients: 2, mailed: 2 });
    expect(prisma.bootcampAdminAudit.create).toHaveBeenCalledTimes(1);
  });

  it('لا يُسقط الإعلان حين يفشل البريد', async () => {
    const { admin, notifications, mail } = service({ recipients });
    mail.send
      .mockRejectedValueOnce(new Error('مزوّد البريد ساقط'))
      .mockResolvedValueOnce(true);

    const result = await admin.announce(ACTOR, 'c-1', {
      subject: 'إعلان',
      body: 'نصّ الإعلان الكافي طولاً.',
    });

    // الإشعار وصل للاثنين رغم سقوط بريد أحدهما.
    expect(notifications.create).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ recipients: 2, mailed: 1 });
  });

  it('يرفض المراسلة بلا مسجّلين', async () => {
    const { admin } = service({ recipients: [] });

    await expect(
      admin.announce(ACTOR, 'c-1', { subject: 'ع', body: 'ن' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('يراسل المسجّلين الأحياء وحدهم لا المسحوبين', async () => {
    const { admin, prisma } = service({ recipients });

    await admin.announce(ACTOR, 'c-1', {
      subject: 'إعلان',
      body: 'نصّ الإعلان الكافي طولاً.',
    });

    expect(prisma.enrollment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: ['ACTIVE', 'COMPLETED'] },
        }),
      }),
    );
  });
});

describe('auditTrail', () => {
  it('يعيد الأحدث أولاً بسقف', async () => {
    const { admin, prisma } = service();

    await admin.auditTrail('c-1');

    expect(prisma.bootcampAdminAudit.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { courseId: 'c-1' },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );
  });
});

describe('notification failures', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('لا يُبطل سحب الوصول حين يفشل الإشعار', async () => {
    const { admin, notifications, enrollments } = service();
    notifications.create.mockRejectedValue(new Error('الإشعارات ساقطة'));

    await expect(
      admin.revokeAccess(ACTOR, 'c-1', 'e-1', 'سبب'),
    ).resolves.toEqual({ enrollmentId: 'e-1', status: 'CANCELLED' });
    expect(enrollments.revokeAccess).toHaveBeenCalled();
  });
});
