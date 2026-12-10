import { describe, expect, it, vi } from 'vitest';
import { BootcampsService, toPartnerViews } from './bootcamps.service';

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
  modules: [
    {
      id: 'module-1',
      title: 'الأساسيات',
      lessons: [
        {
          id: 'lesson-1', title: 'المدخل', durationSeconds: 900, isPreview: false, previewApprovedAt: null,
          type: 'VIDEO', videoUploadId: null, bunnyVideoId: null, videoUrl: 'https://youtu.be/private-1',
        },
        {
          id: 'lesson-2', title: 'التطبيق', durationSeconds: 600, isPreview: false, previewApprovedAt: null,
          type: 'VIDEO', videoUploadId: null, bunnyVideoId: 'bunny-2', videoUrl: null,
        },
        {
          id: 'lesson-3', title: 'طلب معلَّق', durationSeconds: 300, isPreview: true, previewApprovedAt: null,
          type: 'VIDEO', videoUploadId: null, bunnyVideoId: 'bunny-3', videoUrl: null,
        },
        {
          id: 'lesson-4', title: 'وافق الأدمن', durationSeconds: 300, isPreview: true,
          previewApprovedAt: new Date('2026-11-11T10:00:00.000Z'),
          type: 'VIDEO', videoUploadId: null, bunnyVideoId: 'bunny-4', videoUrl: null,
        },
      ],
    },
  ],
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
    bootcampFeedback: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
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

describe('BootcampsService.enrolledDetail', () => {
  it('يُرفق حضور الطالب نفسه لكل جلسة ولا يكشف حضور غيره', async () => {
    const { prisma, bootcamps } = service();
    prisma.enrollment.findFirst.mockResolvedValue({ id: 'e-1' });
    const when = { startAt: new Date('2026-09-01T17:00:00Z'), endAt: new Date('2026-09-01T19:00:00Z'), meetingUrl: null };
    const findMany = vi.fn().mockResolvedValue([
      { id: 's-1', title: 'الأولى', recordingUrl: 'https://v.example/1', ...when, participants: [{ attended: true }] },
      { id: 's-2', title: 'الثانية', recordingUrl: null, ...when, participants: [{ attended: false }] },
      { id: 's-3', title: 'قبل اشتراكه', recordingUrl: null, ...when, participants: [] },
    ]);
    Object.assign(prisma, { liveSession: { findMany } });

    const detail = await bootcamps.enrolledDetail('course-1', 'student-1');

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          participants: {
            where: { studentId: 'student-1' },
            select: { attended: true },
          },
        }),
      }),
    );
    expect(detail.sessions.map((s) => s.attended)).toEqual([true, false, null]);
    expect(detail.sessions[0]).not.toHaveProperty('participants');
  });

  it('لا يرسل رابط جلسة قادمة قبل نافذة الدخول ويرسله داخلها', async () => {
    const { prisma, bootcamps } = service();
    prisma.enrollment.findFirst.mockResolvedValue({ id: 'e-1' });
    const startAt = new Date('2026-12-08T17:00:00Z');
    const row = {
      id: 's-1', title: 'الجلسة الأولى', startAt, endAt: new Date('2026-12-08T19:00:00Z'),
      meetingUrl: 'https://discord.gg/s1', recordingUrl: null, participants: [{ attended: false }],
    };
    Object.assign(prisma, { liveSession: { findMany: vi.fn().mockResolvedValue([row]) } });

    const early = await bootcamps.enrolledDetail('course-1', 'student-1', new Date('2026-12-07T17:00:00Z'));
    expect(early.sessions[0]).toMatchObject({ meetingUrl: null, hasMeetingLink: true });

    const onTime = await bootcamps.enrolledDetail('course-1', 'student-1', new Date('2026-12-08T16:50:00Z'));
    expect(onTime.sessions[0]).toMatchObject({ meetingUrl: 'https://discord.gg/s1', hasMeetingLink: true });
  });
});

describe('BootcampsService.listPublished limit', () => {
  it('reads the whole published catalog by default and a bounded page when asked', async () => {
    const { prisma, bootcamps } = service();
    await bootcamps.listPublished();
    expect(prisma.course.findMany.mock.calls[0]?.[0]).not.toHaveProperty('take');

    await bootcamps.listPublished({ limit: 16 });
    expect(prisma.course.findMany.mock.calls[1]?.[0]).toMatchObject({
      take: 16,
      where: { kind: 'BOOTCAMP', status: 'PUBLISHED', deletedAt: null },
    });
  });

  it('ignores a limit that is not a positive integer instead of passing it to the database', async () => {
    const { prisma, bootcamps } = service();
    for (const limit of [0, -1, 1.5, Number.NaN, Infinity]) {
      await bootcamps.listPublished({ limit });
    }
    for (const [args] of prisma.course.findMany.mock.calls)
      expect(args).not.toHaveProperty('take');
  });
});

describe('BootcampsService catalog order', () => {
  const A = '11111111-1111-4111-8111-111111111111';
  const B = '22222222-2222-4222-8222-222222222222';

  function orderingService() {
    const harness = service();
    const tx = vi.fn().mockResolvedValue([]);
    const updateMany = vi.fn((args: unknown) => ({ op: 'updateMany', args }));
    const update = vi.fn((args: unknown) => ({ op: 'update', args }));
    Object.assign(harness.prisma.course, { updateMany, update });
    Object.assign(harness.prisma, { $transaction: tx });
    return { ...harness, tx, updateMany, update };
  }

  it('lists the admin order first, then the automatic order', async () => {
    const { prisma, bootcamps } = service();
    await bootcamps.listPublished();
    expect(prisma.course.findMany.mock.calls[0]?.[0]).toMatchObject({
      orderBy: [
        { catalogPosition: { sort: 'asc', nulls: 'last' } },
        { startsAt: 'asc' },
        { createdAt: 'desc' },
      ],
    });
  });

  it('writes positions 1..n in one transaction and clears published bootcamps left out', async () => {
    const { prisma, bootcamps, tx, updateMany, update } = orderingService();
    prisma.course.findMany
      .mockResolvedValueOnce([{ id: B }, { id: A }])
      .mockResolvedValueOnce([course]);

    await bootcamps.setCatalogOrder([B, A]);

    expect(prisma.course.findMany.mock.calls[0]?.[0]).toMatchObject({
      where: { id: { in: [B, A] }, kind: 'BOOTCAMP', status: 'PUBLISHED', deletedAt: null },
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        kind: 'BOOTCAMP',
        status: 'PUBLISHED',
        id: { notIn: [B, A] },
        catalogPosition: { not: null },
      },
      data: { catalogPosition: null },
    });
    expect(update.mock.calls.map(([args]) => args)).toEqual([
      { where: { id: B }, data: { catalogPosition: 1 }, select: { id: true } },
      { where: { id: A }, data: { catalogPosition: 2 }, select: { id: true } },
    ]);
    expect(tx).toHaveBeenCalledTimes(1);
    expect(tx.mock.calls[0]?.[0]).toHaveLength(3);
  });

  it('rejects a stale list instead of applying half of it', async () => {
    const { prisma, bootcamps, tx } = orderingService();
    prisma.course.findMany.mockResolvedValueOnce([{ id: A }]);

    await expect(bootcamps.setCatalogOrder([A, B])).rejects.toThrow(
      /تغيّرت قائمة المعسكرات/,
    );
    expect(tx).not.toHaveBeenCalled();
  });

  it('reset clears every manual position', async () => {
    const { bootcamps, updateMany } = orderingService();
    await bootcamps.resetCatalogOrder();
    expect(updateMany).toHaveBeenCalledWith({
      where: { kind: 'BOOTCAMP', catalogPosition: { not: null } },
      data: { catalogPosition: null },
    });
  });
});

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
    const { prisma, bootcamps } = service();

    const view = await bootcamps.getBySlug('product-bootcamp');

    expect(view).not.toHaveProperty('discordUrl');
    expect(view.course).not.toHaveProperty('discordUrl');
    expect(view.course).not.toHaveProperty('createdById');
    expect(view.course).not.toHaveProperty('streampayProductId');
    expect(view.course).not.toHaveProperty('modules');
    expect(view.curriculum).toEqual([
      {
        id: 'module-1',
        title: 'الأساسيات',
        lessons: [
          // أول درس قابل للمشاهدة معاينة مجانية تلقائياً، ولا يخرج مصدر الفيديو.
          { id: 'lesson-1', title: 'المدخل', durationSeconds: 900, isPreview: true },
          { id: 'lesson-2', title: 'التطبيق', durationSeconds: 600, isPreview: false },
          // علامة المرشد بلا موافقة الأدمن لا تُظهر زراً.
          { id: 'lesson-3', title: 'طلب معلَّق', durationSeconds: 300, isPreview: false },
          { id: 'lesson-4', title: 'وافق الأدمن', durationSeconds: 300, isPreview: true },
        ],
      },
    ]);
    expect(prisma.course.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'PUBLISHED' }),
        include: expect.objectContaining({
          modules: {
            where: { deletedAt: null },
            orderBy: [{ order: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              title: true,
              lessons: {
                where: { deletedAt: null },
                orderBy: [{ order: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
                select: {
                  id: true,
                  title: true,
                  durationSeconds: true,
                  isPreview: true,
                  previewApprovedAt: true,
                  type: true,
                  videoUploadId: true,
                  bunnyVideoId: true,
                  videoUrl: true,
                },
              },
            },
          },
        }),
      }),
    );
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
  it('يقبل التسجيل المبكر في معسكر «قريباً»', async () => {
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

    await expect(bootcamps.ensurePurchasable('course-1')).resolves.toBeUndefined();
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

  /*
   * هذا هو ما يجعل زرّ «إقفال التسجيل» في لوحة الأدمن قفلاً حقيقياً لا شارةً
   * في جدول: الزرّ يضع `enrollmentClosesAt = now`، وهذه الدالة هي بوّابة
   * `POST /payments/course`. بدون هذا الاختبار يبقى القفل ادّعاءً في الواجهة.
   */
  it('يرفض الشراء بعد بلوغ موعد إغلاق التسجيل', async () => {
    const { prisma, bootcamps } = service();
    prisma.course.findFirst.mockResolvedValue({
      kind: 'BOOTCAMP',
      seats: 20,
      startsAt: new Date('2030-01-01T00:00:00.000Z'),
      endsAt: null,
      // ما يكتبه `BootcampAdminService.closeEnrollment`: لحظةٌ مضت.
      enrollmentClosesAt: new Date('2020-01-01T00:00:00.000Z'),
      deliveryMode: 'LIVE',
      comingSoon: false,
    });
    prisma.enrollment.groupBy.mockResolvedValue([]);

    await expect(bootcamps.ensurePurchasable('course-1')).rejects.toThrow(
      'أُغلق التسجيل',
    );
  });

  it('يقبل الشراء بعد إعادة الفتح (تفريغ موعد الإغلاق)', async () => {
    const { prisma, bootcamps } = service();
    prisma.course.findFirst.mockResolvedValue({
      kind: 'BOOTCAMP',
      seats: 20,
      // معسكر بدأ فعلاً: إعادة الفتح تُتيح شراءه، وهو المقصود من الزرّ.
      startsAt: new Date('2020-01-01T00:00:00.000Z'),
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

/** باني مخصّص لـ`participants` — يحتاج جداول لا يلمسها باني الخصوصية أعلاه. */
function rosterService(over: {
  course?: { isFree: boolean; price: number };
  enrollments?: unknown[];
  sessions?: unknown[];
  payments?: unknown[];
}) {
  const prisma = {
    course: {
      findUnique: vi
        .fn()
        .mockResolvedValue(over.course ?? { isFree: false, price: 500 }),
    },
    enrollment: { findMany: vi.fn().mockResolvedValue(over.enrollments ?? []) },
    liveSession: { findMany: vi.fn().mockResolvedValue(over.sessions ?? []) },
    payment: { findMany: vi.fn().mockResolvedValue(over.payments ?? []) },
  };
  return {
    prisma,
    bootcamps: new BootcampsService(prisma as never, { notifyAdmins: vi.fn() } as never),
  };
}

function enrollmentRow(over: Record<string, unknown> = {}) {
  return {
    id: 'e-1',
    status: 'ACTIVE',
    enrolledAt: new Date('2026-08-01T00:00:00.000Z'),
    progressPercent: 0,
    student: {
      id: 's-1',
      fullName: 'أحمد',
      email: 'a@b.co',
      lastLoginAt: new Date('2026-09-01T00:00:00.000Z'),
    },
    certificate: null,
    ...over,
  };
}

describe('BootcampsService.participants', () => {
  const NOW = new Date('2026-09-04T12:00:00.000Z');

  it('يعدّ الجلسات المنقضية لا المُعلَنة منتهية وحدها', async () => {
    const { bootcamps, prisma } = rosterService({});

    await bootcamps.participants('c-1', NOW);

    const where = prisma.liveSession.findMany.mock.calls[0]?.[0].where;
    // المقام: `COMPLETED` أو ما مضى وقته — والملغاة مستثناة في الحالتين.
    expect(where.OR).toEqual([
      { status: 'COMPLETED' },
      { endAt: { lt: NOW } },
    ]);
    expect(where.status).toEqual({ not: 'CANCELLED' });
  });

  it('يحسب نسبة الحضور على الجلسات المنقضية', async () => {
    const { bootcamps } = rosterService({
      enrollments: [enrollmentRow()],
      sessions: [
        { participants: [{ studentId: 's-1', attended: true }] },
        { participants: [{ studentId: 's-1', attended: true }] },
        { participants: [{ studentId: 's-1', attended: false }] },
        { participants: [{ studentId: 's-1', attended: false }] },
      ],
      payments: [{ userId: 's-1' }],
    });

    const [row] = await bootcamps.participants('c-1', NOW);

    expect(row).toMatchObject({ attended: 2, totalSessions: 4, attendanceRate: 50 });
  });

  it('يُظهر المسحوب وصولهم ويميّزهم بـhasAccess', async () => {
    const { bootcamps, prisma } = rosterService({
      enrollments: [
        enrollmentRow(),
        enrollmentRow({
          id: 'e-2',
          status: 'CANCELLED',
          student: {
            id: 's-2',
            fullName: 'سارة',
            email: 'c@d.co',
            lastLoginAt: null,
          },
        }),
      ],
      payments: [{ userId: 's-1' }, { userId: 's-2' }],
    });

    const rows = await bootcamps.participants('c-1', NOW);

    // لا ترشيح على الحالة: من سُحب وصوله يبقى مرئياً ليُعاد.
    expect(prisma.enrollment.findMany.mock.calls[0]?.[0].where).not.toHaveProperty(
      'status',
    );
    expect(rows.map((r) => r.hasAccess)).toEqual([true, false]);
    expect(rows[1]).toMatchObject({ enrollmentStatus: 'CANCELLED' });
  });

  it('يعدّ المعسكر المجاني مدفوعاً للجميع بلا استعلام دفعات', async () => {
    const { bootcamps, prisma } = rosterService({
      course: { isFree: true, price: 0 },
      enrollments: [enrollmentRow()],
    });

    const [row] = await bootcamps.participants('c-1', NOW);

    expect(row?.hasPaid).toBe(true);
    expect(prisma.payment.findMany).not.toHaveBeenCalled();
  });

  it('يسم من لا دفعة له في معسكر مدفوع', async () => {
    const { bootcamps } = rosterService({
      enrollments: [enrollmentRow()],
      payments: [],
    });

    const [row] = await bootcamps.participants('c-1', NOW);

    expect(row?.hasPaid).toBe(false);
  });

  it('يعيد صفراً بلا جلسات منقضية بدل قسمة على صفر', async () => {
    const { bootcamps } = rosterService({
      enrollments: [enrollmentRow()],
      sessions: [],
      payments: [{ userId: 's-1' }],
    });

    const [row] = await bootcamps.participants('c-1', NOW);

    expect(row).toMatchObject({ totalSessions: 0, attendanceRate: 0 });
  });
});

describe('toPartnerViews', () => {
  const partner = {
    id: 'p1',
    slug: 'uni-a',
    name: 'جامعة أ',
    logoUrl: null,
    websiteUrl: 'https://a.edu.sa',
    bio: 'نبذة',
    publishedAt: new Date('2026-09-01T00:00:00Z'),
    archivedAt: null,
  };

  it('معسكر بلا شركاء ⇒ مصفوفة فارغة لا undefined', () => {
    expect(toPartnerViews(undefined)).toEqual([]);
  });

  it('يحذف أختام النشر والأرشفة ويشتقّ منها hasPage', () => {
    const [published, archived, draft] = toPartnerViews([
      { type: 'PARTNERSHIP', partner },
      { type: 'SPONSORSHIP', partner: { ...partner, id: 'p2', archivedAt: new Date() } },
      { type: 'COLLABORATION', partner: { ...partner, id: 'p3', publishedAt: null } },
    ]);

    expect(published).toEqual({
      id: 'p1',
      slug: 'uni-a',
      name: 'جامعة أ',
      logoUrl: null,
      websiteUrl: 'https://a.edu.sa',
      bio: 'نبذة',
      type: 'PARTNERSHIP',
      hasPage: true,
    });
    // المؤرشف يبقى معروضاً على معسكره، لكن بلا رابط إلى صفحة تردّ ٤٠٤.
    expect(archived).toMatchObject({ id: 'p2', hasPage: false });
    expect(draft).toMatchObject({ id: 'p3', hasPage: false });
    expect(published).not.toHaveProperty('archivedAt');
  });
});

describe('BootcampsService.listRemovedForStudent', () => {
  it('يعيد المعسكرات المحذوفة التي كان الطالب مشتركاً فيها بعنوانها وتاريخ إزالتها', async () => {
    const { prisma, bootcamps } = service();
    const removedAt = new Date('2026-10-01T10:00:00Z');
    const enrolledAt = new Date('2026-09-01T10:00:00Z');
    const findMany = vi.fn().mockResolvedValue([
      { courseId: 'c9', enrolledAt, course: { title: 'معسكر قديم', deletedAt: removedAt } },
    ]);
    (prisma.enrollment as Record<string, unknown>).findMany = findMany;

    await expect(bootcamps.listRemovedForStudent('student-1')).resolves.toEqual([
      { courseId: 'c9', title: 'معسكر قديم', enrolledAt, removedAt },
    ]);
    expect(findMany.mock.calls[0]![0].where).toMatchObject({
      studentId: 'student-1',
      deletedAt: null,
      status: { in: ['ACTIVE', 'COMPLETED'] },
      course: { kind: 'BOOTCAMP', deletedAt: { not: null } },
    });
  });
});

describe('BootcampsService.getBySlug — تقييم الخرّيجين العام', () => {
  const feedback = (count: number) =>
    Array.from({ length: count }, () => ({
      overallRating: 5,
      hadIssues: false,
      skillsImpact: 'FULLY',
    }));

  it('يقرأ الأعمدة المجمَّعة وحدها — لا نصوص الاستبيان ولا هوية أصحابها', async () => {
    const { prisma, bootcamps } = service();

    await bootcamps.getBySlug('product-bootcamp');

    expect(prisma.bootcampFeedback.findMany).toHaveBeenCalledWith({
      where: { courseId: expect.any(String) },
      select: { overallRating: true, hadIssues: true, skillsImpact: true },
    });
  });

  it('ينشر الآراء المعتمدة وحدها، بالاسم الأول، ولا يختار حقول الاستبيان الخاصة', async () => {
    const { prisma, bootcamps } = service();
    const consentAt = new Date('2026-11-10T09:00:00Z');
    prisma.bootcampFeedback.findMany.mockImplementation(
      async (args: { where: { publicReviewStatus?: string } }) =>
        args.where.publicReviewStatus === 'APPROVED'
          ? [
              {
                id: 'fb-1',
                overallRating: 5,
                publicReview: 'معسكر عملي غيّر طريقتي في بناء المشاريع.',
                publicReviewConsentAt: consentAt,
                createdAt: new Date('2026-11-01T09:00:00Z'),
                student: { fullName: 'سارة أحمد العتيبي' },
              },
            ]
          : [],
    );
    prisma.bootcampFeedback.count.mockResolvedValue(1);

    const view = await bootcamps.getBySlug('product-bootcamp');

    expect(view.reviews).toEqual([
      {
        id: 'fb-1',
        name: 'سارة',
        rating: 5,
        text: 'معسكر عملي غيّر طريقتي في بناء المشاريع.',
        writtenAt: consentAt,
      },
    ]);
    expect(view.reviewsTotal).toBe(1);
    // الرأي المنشور لا يفتح التقييم المجمَّع: ذاك له حدّه.
    expect(view.rating).toBeNull();

    const approved = {
      courseId: expect.any(String),
      publicReviewStatus: 'APPROVED',
      publicReview: { not: null },
      enrollment: { deletedAt: null },
    };
    const reviewsQuery = prisma.bootcampFeedback.findMany.mock.calls
      .map(([args]) => args as { where: Record<string, unknown>; select: Record<string, unknown>; take?: number })
      .find((args) => args.where.publicReviewStatus === 'APPROVED');
    expect(reviewsQuery).toBeDefined();
    if (!reviewsQuery) throw new Error('Expected a dedicated published reviews query');
    expect(reviewsQuery.where).toEqual(approved);
    expect(reviewsQuery.take).toBe(12);
    expect(Object.keys(reviewsQuery.select).sort()).toEqual([
      'createdAt',
      'id',
      'overallRating',
      'publicReview',
      'publicReviewConsentAt',
      'student',
    ]);
    expect(reviewsQuery.select.student).toEqual({ select: { fullName: true } });
    expect(prisma.bootcampFeedback.count).toHaveBeenCalledWith({ where: approved });
  });

  it('لا يعرض تقييماً قبل بلوغ حدّ الردود', async () => {
    const { prisma, bootcamps } = service();
    prisma.bootcampFeedback.findMany.mockResolvedValue(feedback(4));

    expect((await bootcamps.getBySlug('product-bootcamp')).rating).toBeNull();
  });

  it('يعرض المتوسط والعدد عند بلوغ الحدّ', async () => {
    const { prisma, bootcamps } = service();
    prisma.bootcampFeedback.findMany.mockResolvedValue(feedback(5));

    expect((await bootcamps.getBySlug('product-bootcamp')).rating).toEqual({
      average: 5,
      count: 5,
      skillsFullyPercent: 100,
    });
  });
});
