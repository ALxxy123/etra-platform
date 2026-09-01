import { describe, expect, it, vi } from 'vitest';
import { BootcampsService } from './bootcamps.service';

const course = {
  id: 'course-1',
  title: 'معسكر المنتجات',
  slug: 'product-bootcamp',
  kind: 'BOOTCAMP',
  status: 'PUBLISHED',
  startsAt: new Date('2026-09-07T15:00:00.000Z'),
  endsAt: new Date('2026-10-05T15:00:00.000Z'),
  enrollmentClosesAt: null,
  seats: 20,
  discordUrl: 'https://discord.gg/private',
  createdById: 'admin-1',
  streampayProductId: 'streampay-product-1',
  createdAt: new Date('2026-08-30T08:00:00.000Z'),
  mentor: null,
} as const;

function service() {
  const prisma = {
    course: {
      findMany: vi.fn().mockResolvedValue([course]),
      findFirst: vi.fn().mockResolvedValue(course),
    },
    enrollment: {
      groupBy: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    },
  };
  // إشعار المديرين لا يخصّ هذه الاختبارات (خصوصية الحقول العامة)، لكن الخدمة
  // تعتمده لتنبيه تجاوز السعة عند التسوية.
  const notifications = { notifyAdmins: vi.fn().mockResolvedValue(undefined) };
  return {
    prisma,
    notifications,
    bootcamps: new BootcampsService(prisma as never, notifications as never),
  };
}

describe('BootcampsService public privacy', () => {
  it('does not expose private course fields anywhere in the anonymous list', async () => {
    const { bootcamps } = service();

    const [view] = await bootcamps.listPublished();

    expect(view).not.toHaveProperty('discordUrl');
    expect(view?.course).not.toHaveProperty('discordUrl');
    expect(view?.course).not.toHaveProperty('createdById');
    expect(view?.course).not.toHaveProperty('streampayProductId');
    expect(view?.course).toHaveProperty(
      'createdAt',
      new Date('2026-08-30T08:00:00.000Z'),
    );
  });

  it('does not expose private course fields to an anonymous detail viewer', async () => {
    const { bootcamps } = service();

    const view = await bootcamps.getBySlug('product-bootcamp');

    expect(view).not.toHaveProperty('discordUrl');
    expect(view.course).not.toHaveProperty('discordUrl');
    expect(view.course).not.toHaveProperty('createdById');
    expect(view.course).not.toHaveProperty('streampayProductId');
  });

  it('keeps private course fields for an enrolled viewer', async () => {
    const { prisma, bootcamps } = service();
    prisma.enrollment.findFirst.mockResolvedValue({ id: 'enrollment-1' });

    const view = await bootcamps.getBySlug('product-bootcamp', 'student-1');

    expect(view.discordUrl).toBe('https://discord.gg/private');
    expect(view.course).toHaveProperty(
      'discordUrl',
      'https://discord.gg/private',
    );
    expect(view.course).toHaveProperty('createdById', 'admin-1');
    expect(view.course).toHaveProperty(
      'streampayProductId',
      'streampay-product-1',
    );
  });

  it('keeps private course fields in mentor and admin views', async () => {
    const { bootcamps } = service();

    const [mentorViews, adminViews] = await Promise.all([
      bootcamps.listForMentor('mentor-1'),
      bootcamps.listForAdmin(),
    ]);

    for (const view of [...mentorViews, ...adminViews]) {
      expect(view.discordUrl).toBe('https://discord.gg/private');
      expect(view.course).toHaveProperty(
        'discordUrl',
        'https://discord.gg/private',
      );
      expect(view.course).toHaveProperty('createdById', 'admin-1');
      expect(view.course).toHaveProperty(
        'streampayProductId',
        'streampay-product-1',
      );
    }
  });
});

/**
 * منع الشراء حراسةً في الخادم لا في الزرّ فقط.
 */
describe('BootcampsService.ensurePurchasable', () => {
  it('يرفض «قريباً» برسالة عربية واضحة', async () => {
    const { prisma, bootcamps } = service();
    prisma.course.findFirst.mockResolvedValue({
      kind: 'BOOTCAMP',
      seats: 20,
      startsAt: new Date('2030-01-01T00:00:00.000Z'),
      endsAt: null,
      enrollmentClosesAt: null,
      deliveryMode: 'LIVE',
      comingSoon: true,
    });
    prisma.enrollment.groupBy.mockResolvedValue([]);

    await expect(bootcamps.ensurePurchasable('course-1')).rejects.toThrow(
      'لم يُفتح التسجيل',
    );
  });

  it('يقبل المعسكر المفتوح بلا علامة «قريباً»', async () => {
    const { prisma, bootcamps } = service();
    prisma.course.findFirst.mockResolvedValue({
      kind: 'BOOTCAMP',
      seats: 20,
      startsAt: new Date('2030-01-01T00:00:00.000Z'),
      endsAt: null,
      enrollmentClosesAt: null,
      deliveryMode: 'LIVE',
      comingSoon: false,
    });
    prisma.enrollment.groupBy.mockResolvedValue([]);

    await expect(bootcamps.ensurePurchasable('course-1')).resolves.toBeUndefined();
  });
});

/**
 * تجاوز السعة عند التسوية.
 *
 * المال أُخذ فعلاً، فالوصول يُمنح دائماً — والدالّة تُشعر ولا ترمي. لو رمت
 * لسقطت التسوية كلها ولخسر عميلٌ دفع ثمنه وصولَه.
 */
describe('BootcampsService.noteOversellAtSettlement', () => {
  const full = {
    kind: 'BOOTCAMP',
    title: 'معسكر ممتلئ',
    seats: 1,
    startsAt: new Date('2030-01-01T00:00:00.000Z'),
    endsAt: null,
    enrollmentClosesAt: null,
  };

  it('يُشعر المديرين ولا يرمي حين تكتمل المقاعد', async () => {
    const { bootcamps, notifications, prisma } = service();
    prisma.course.findFirst.mockResolvedValue(full);
    prisma.enrollment.groupBy.mockResolvedValue([
      { courseId: 'course-1', _count: { _all: 1 } },
    ]);

    await expect(
      bootcamps.noteOversellAtSettlement('course-1', 'student-1'),
    ).resolves.toBeUndefined();

    expect(notifications.notifyAdmins).toHaveBeenCalledTimes(1);
  });

  it('لا يُشعر حين تبقى مقاعد', async () => {
    const { bootcamps, notifications, prisma } = service();
    prisma.course.findFirst.mockResolvedValue({ ...full, seats: 50 });
    prisma.enrollment.groupBy.mockResolvedValue([]);

    await bootcamps.noteOversellAtSettlement('course-1', 'student-1');

    expect(notifications.notifyAdmins).not.toHaveBeenCalled();
  });

  it('يبتلع خطأ القاعدة ولا يُسقط التسوية', async () => {
    const { bootcamps } = service();
    prismaThrows(bootcamps);

    await expect(
      bootcamps.noteOversellAtSettlement('course-1', 'student-1'),
    ).resolves.toBeUndefined();
  });
});

function prismaThrows(bootcamps: unknown) {
  // الوصول للـprisma الداخلي مقصود: نحاكي عطل قاعدة أثناء التسوية.
  (bootcamps as { prisma: { course: { findFirst: unknown } } }).prisma.course.findFirst =
    vi.fn().mockRejectedValue(new Error('db down'));
}
