import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { describe, expect, it, vi } from 'vitest';
import { CoursesService, stripCommerceFields } from './courses.service';

const admin = { id: 'a1', role: ROLES.ADMIN } as AuthUser;
const mentor = { id: 'm1', role: ROLES.MENTOR } as AuthUser;

const edit = {
  title: 'معسكر الذكاء الاصطناعي',
  description: 'وصف محدَّث',
  price: 1,
  compareAtPrice: 2,
  isFree: true,
  status: 'PUBLISHED',
  seats: 9999,
  mentorId: 'm1',
  discordUrl: 'https://discord.gg/hijack',
  enrollmentClosesAt: new Date(),
};

describe('حقول الأدمن وحده', () => {
  it('المرشد يعدّل المحتوى ولا يمسّ التجارة ولا التحكّم', () => {
    const result = stripCommerceFields(edit, mentor);

    // ما يملكه
    expect(result.title).toBe('معسكر الذكاء الاصطناعي');
    expect(result.description).toBe('وصف محدَّث');

    // ما لا يملكه: تسعير المنتج ونشره وفتح الوصول قرارات ليست له
    for (const field of [
      'price',
      'compareAtPrice',
      'isFree',
      'status',
      'seats',
      'mentorId',
      'discordUrl',
      'enrollmentClosesAt',
    ]) {
      expect(result, `${field} يجب أن يُحذف`).not.toHaveProperty(field);
    }
  });

  it('الأدمن يمرّ بكل شيء بلا مساس', () => {
    expect(stripCommerceFields(edit, admin)).toEqual(edit);
  });

  it('لا يعدّل المُدخل الأصلي', () => {
    const input = { ...edit };
    stripCommerceFields(input, mentor);

    expect(input.price).toBe(1);
  });
});

const storedCourse = {
  id: 'course-1',
  title: 'أساسيات تطوير المنتجات',
  slug: 'product-foundations',
  thumbnailUrl: '/editorial/etra-code-fallback.webp',
  price: '330.00',
  isFree: false,
  level: 'BEGINNER',
  startsAt: new Date('2026-09-07T15:00:00.000Z'),
  endsAt: new Date('2026-10-05T15:00:00.000Z'),
  durationMinutes: 900,
  seats: 20,
  discordUrl: 'https://discord.gg/private',
  createdById: 'admin-1',
  streampayProductId: 'streampay-product-1',
  status: 'PUBLISHED',
} as const;

const publicCourse = {
  ...storedCourse,
  category: { id: 'category-1', name: 'المنتجات' },
} as const;

function publicService() {
  const repository = {
    list: vi.fn().mockResolvedValue([[publicCourse], 1]),
    findBySlug: vi.fn().mockResolvedValue(storedCourse),
    findPublicBySlug: vi.fn().mockResolvedValue(publicCourse),
  };
  return {
    repository,
    service: new CoursesService(repository as never, {} as never),
  };
}

function expectPublicCourse(result: object) {
  expect(result).not.toHaveProperty('discordUrl');
  expect(result).not.toHaveProperty('createdById');
  expect(result).not.toHaveProperty('streampayProductId');
  expect(result).toMatchObject({
    id: 'course-1',
    title: 'أساسيات تطوير المنتجات',
    slug: 'product-foundations',
    thumbnailUrl: '/editorial/etra-code-fallback.webp',
    price: '330.00',
    isFree: false,
    level: 'BEGINNER',
    category: { id: 'category-1', name: 'المنتجات' },
    startsAt: new Date('2026-09-07T15:00:00.000Z'),
    endsAt: new Date('2026-10-05T15:00:00.000Z'),
    durationMinutes: 900,
    seats: 20,
  });
}

/*
 * رُصد في الإنتاج (2026-09-02): إنشاء معسكر بلا مرشد ولا تصنيف كان يرتدّ 500.
 * نموذج الأدمن يرسل `mentorId: null` صراحةً حين لا يُختار مرشد، و`null` كان
 * يُترجَم إلى `disconnect` — وهو تعبير تعديل لا إنشاء، فترفضه Prisma. على
 * الإنشاء «لا مرشد» يعني ببساطة إسقاط المفتاح.
 */
describe('CoursesService.create — علاقات فارغة', () => {
  function createdData(repository: {
    create: ReturnType<typeof vi.fn>;
  }): Record<string, unknown> {
    return repository.create.mock.calls[0]?.[0] as Record<string, unknown>;
  }

  function createService() {
    const repository = {
      findBySlug: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation((data) => Promise.resolve(data)),
    };
    return {
      repository,
      service: new CoursesService(repository as never, {} as never),
    };
  }

  const draft = {
    title: 'معسكر البنية التحتية والشبكات',
    slug: 'enterprise-network-infrastructure-bootcamp',
    description: 'وصف',
    price: 0,
    isFree: true,
    status: 'DRAFT',
  };

  it('mentorId/categoryId بقيمة null لا يولّدان disconnect', async () => {
    const { repository, service } = createService();

    await service.create(
      { ...draft, mentorId: null, categoryId: null } as never,
      { id: 'admin-1', role: ROLES.ADMIN } as AuthUser,
    );

    const data = createdData(repository);
    expect(data).not.toHaveProperty('mentor');
    expect(data).not.toHaveProperty('category');
    expect(data.createdBy).toEqual({ connect: { id: 'admin-1' } });
  });

  it('المعرّف الموجود يُربط بـconnect', async () => {
    const { repository, service } = createService();

    await service.create(
      { ...draft, mentorId: 'm1', categoryId: 'cat-1' } as never,
      { id: 'admin-1', role: ROLES.ADMIN } as AuthUser,
    );

    const data = createdData(repository);
    expect(data.mentor).toEqual({ connect: { id: 'm1' } });
    expect(data.category).toEqual({ connect: { id: 'cat-1' } });
  });

  /*
   * حارسٌ على باب التعديل وحده ليس حارساً: `POST /courses` مفتوح للمرشد،
   * فمن مُنع من تسعير معسكر قائم كان يُنشئ معسكراً بسعره ونشره ويسند نفسه
   * إليه ويضع رابط دخوله.
   */
  it('المرشد ينشئ محتوى لا تجارة — الحقول الإدارية تُسقَط', async () => {
    const { repository, service } = createService();

    await service.create(
      {
        ...draft,
        price: 3000,
        compareAtPrice: 4000,
        isFree: false,
        status: 'PUBLISHED',
        seats: 9999,
        mentorId: 'm1',
        discordUrl: 'https://discord.gg/hijack',
        deliveryMode: 'RECORDED',
        comingSoon: true,
        features: ['شهادة معتمدة'],
        faqs: [{ question: 'متى يبدأ؟', answer: 'الأسبوع القادم.' }],
        hasCertificate: false,
      } as never,
      mentor,
    );

    const data = createdData(repository);
    for (const field of [
      'price',
      'compareAtPrice',
      'isFree',
      'status',
      'seats',
      'discordUrl',
      'deliveryMode',
      'comingSoon',
      'features',
      'faqs',
      'hasCertificate',
    ]) {
      expect(data, `${field} يجب أن يُحذف`).not.toHaveProperty(field);
    }
    // إسناد النفس مرفوض كذلك: `mentorId` من حقول الأدمن، فلا `mentor` أصلاً.
    expect(data).not.toHaveProperty('mentor');
    // ولا `publishedAt`: النشر قرار أدمن، وإسقاط `status` يجب أن يُسقطه معه.
    expect(data).not.toHaveProperty('publishedAt');
    // وما يملكه يمرّ: الأثر الإداري لمن أنشأ السجلّ يبقى.
    expect(data.title).toBe(draft.title);
    expect(data.createdBy).toEqual({ connect: { id: 'm1' } });
  });

  it('الأدمن ينشر فيُختم publishedAt', async () => {
    const { repository, service } = createService();

    await service.create({ ...draft, status: 'PUBLISHED' } as never, admin);

    const data = createdData(repository);
    expect(data.status).toBe('PUBLISHED');
    expect(data.publishedAt).toBeInstanceOf(Date);
  });

  it('يرفض نشر معسكر مباشر يمتد بعد شهرين تقويميين من بدايته', async () => {
    const { repository, service } = createService();

    await expect(
      service.create(
        {
          ...draft,
          status: 'PUBLISHED',
          deliveryMode: 'LIVE',
          startsAt: new Date('2026-01-31T21:00:00.000Z'),
          endsAt: new Date('2026-04-01T21:00:00.000Z'),
        } as never,
        admin,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(repository.create).not.toHaveBeenCalled();
  });
});

describe('CoursesService.update — صلاحية جدول المعسكر', () => {
  const course = {
    id: 'course-1',
    status: 'PUBLISHED',
    deliveryMode: 'LIVE',
    startsAt: new Date('2026-01-10T10:00:00.000Z'),
    endsAt: new Date('2026-02-10T10:00:00.000Z'),
  };

  function buildScheduleUpdate(expiresAt: Date | null) {
    const repository = {
      findById: vi.fn().mockResolvedValue(course),
      findBySlug: vi.fn().mockResolvedValue(null),
      earliestActiveTimedEnrollmentExpiry: vi.fn().mockResolvedValue(expiresAt),
      update: vi.fn().mockImplementation((_id, data) => Promise.resolve(data)),
    };
    const access = { ensureCanManageCourse: vi.fn().mockResolvedValue(course) };
    return {
      repository,
      service: new CoursesService(repository as never, access as never),
    };
  }

  it('يرفض تأجيل النهاية بعد أقرب انتهاء وصول نشط', async () => {
    const expiry = new Date('2026-03-10T10:00:00.000Z');
    const { repository, service } = buildScheduleUpdate(expiry);

    await expect(
      service.update(
        'course-1',
        { endsAt: new Date(expiry.getTime() + 1) } as never,
        admin,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('يسمح بنهاية عند حد الصلاحية تماماً', async () => {
    const expiry = new Date('2026-03-10T10:00:00.000Z');
    const { repository, service } = buildScheduleUpdate(expiry);

    await expect(
      service.update('course-1', { endsAt: expiry } as never, admin),
    ).resolves.toBeTruthy();
    expect(repository.update).toHaveBeenCalledOnce();
  });

  it('لا يفحص التسجيلات عند تعديل عنوان فقط', async () => {
    const { repository, service } = buildScheduleUpdate(
      new Date('2026-03-10T10:00:00.000Z'),
    );

    await service.update('course-1', { title: 'عنوان جديد' } as never, admin);

    expect(repository.earliestActiveTimedEnrollmentExpiry).not.toHaveBeenCalled();
  });
});

/*
 * رُصد في الإنتاج (2026-09-10): الأدمن نقل معسكراً من مرشد إلى آخر، فبقي
 * طلابه في «طلابي» عند المرشد القديم وغابوا عن الجديد. `Enrollment.mentorId`
 * يُنسخ من الدورة لحظة التسجيل، وتغيير مرشد الدورة لم يكن يمسّ تلك النسخ.
 * نقل المرشد يجب أن ينقل معه طلاب الدورة الذين كانوا يتبعونه.
 */
describe('CoursesService.update — نقل المرشد ينقل طلابه', () => {
  function updateService() {
    const repository = {
      findBySlug: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockImplementation((_id, data) => Promise.resolve(data)),
      updateWithMentorHandover: vi.fn().mockImplementation((_id, data) =>
        Promise.resolve({ course: data, moved: { enrollments: 3, sessions: 2 } }),
      ),
      previewMentorHandover: vi.fn(),
    };
    const access = { ensureCanManageCourse: vi.fn().mockResolvedValue(undefined) };
    return {
      repository,
      service: new CoursesService(repository as never, access as never),
    };
  }

  it('يعيد الدورة نفسها — شكل الاستجابة لا يتغيّر بالنقل', async () => {
    const { service } = updateService();

    const result = await service.update('course-1', { mentorId: 'm2' } as never, admin);

    expect(result).toMatchObject({ mentor: { connect: { id: 'm2' } } });
    expect(result).not.toHaveProperty('moved');
  });

  it('المعاينة: دورة غير موجودة ⇒ 404', async () => {
    const { repository, service } = updateService();
    repository.previewMentorHandover.mockResolvedValue(null);

    await expect(service.previewMentorHandover('missing', 'm2')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('المعاينة: مرشد غير موجود ⇒ 404 لا أرقام مضلّلة', async () => {
    const { repository, service } = updateService();
    repository.previewMentorHandover.mockResolvedValue({ changes: true, to: null });

    await expect(service.previewMentorHandover('course-1', 'ghost')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('المعاينة: إلغاء الإسناد مقبول بلا مرشد هدف', async () => {
    const { repository, service } = updateService();
    const preview = { changes: true, to: null, from: { id: 'm1', fullName: 'أ' } };
    repository.previewMentorHandover.mockResolvedValue(preview);

    await expect(service.previewMentorHandover('course-1', null)).resolves.toBe(preview);
    expect(repository.previewMentorHandover).toHaveBeenCalledWith('course-1', null);
  });

  it('الأدمن يغيّر المرشد فيُنقل الطلاب معه', async () => {
    const { repository, service } = updateService();

    await service.update('course-1', { mentorId: 'm2' } as never, admin);

    expect(repository.updateWithMentorHandover).toHaveBeenCalledWith(
      'course-1',
      expect.objectContaining({ mentor: { connect: { id: 'm2' } } }),
      'm2',
    );
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('فكّ المرشد يُسقط الطلاب عن المرشد القديم', async () => {
    const { repository, service } = updateService();

    await service.update('course-1', { mentorId: null } as never, admin);

    expect(repository.updateWithMentorHandover).toHaveBeenCalledWith(
      'course-1',
      expect.anything(),
      null,
    );
  });

  it('تعديل لا يمسّ المرشد لا يمسّ التسجيلات', async () => {
    const { repository, service } = updateService();

    await service.update('course-1', { title: 'عنوان' } as never, admin);

    expect(repository.update).toHaveBeenCalled();
    expect(repository.updateWithMentorHandover).not.toHaveBeenCalled();
  });

  it('المرشد لا يستطيع نقل الطلاب — mentorId يُسقَط من تعديله', async () => {
    const { repository, service } = updateService();

    await service.update('course-1', { mentorId: 'm1' } as never, mentor);

    expect(repository.updateWithMentorHandover).not.toHaveBeenCalled();
  });
});

describe('CoursesService — شركاء المعسكر', () => {
  const P1 = '11111111-1111-4111-8111-111111111111';
  const P2 = '22222222-2222-4222-8222-222222222222';

  function partnerService(
    partners: Array<{ id: string; archivedAt: Date | null }>,
    linked: string[] = [],
  ) {
    const repository = {
      findById: vi.fn(),
      findBySlug: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation((data) => Promise.resolve(data)),
      update: vi.fn().mockImplementation((_id, data) => Promise.resolve(data)),
      findPartnersForLinking: vi.fn().mockResolvedValue(partners),
      linkedPartnerIds: vi.fn().mockResolvedValue(linked),
    };
    const access = { ensureCanManageCourse: vi.fn().mockResolvedValue(undefined) };
    return {
      repository,
      service: new CoursesService(repository as never, access as never),
    };
  }

  const draft = { title: 'معسكر', slug: 'camp', status: 'DRAFT' };

  it('الإنشاء يربط الشركاء بترتيب المصفوفة', async () => {
    const { repository, service } = partnerService([
      { id: P1, archivedAt: null },
      { id: P2, archivedAt: null },
    ]);

    await service.create(
      {
        ...draft,
        partners: [
          { partnerId: P2, type: 'SPONSORSHIP' },
          { partnerId: P1, type: 'PARTNERSHIP' },
        ],
      } as never,
      admin,
    );

    expect(repository.create.mock.calls[0]?.[0].partners).toEqual({
      create: [
        { partnerId: P2, type: 'SPONSORSHIP', sortOrder: 0 },
        { partnerId: P1, type: 'PARTNERSHIP', sortOrder: 1 },
      ],
    });
  });

  it('التعديل يستبدل الربط كاملاً في الكتابة نفسها', async () => {
    const { repository, service } = partnerService([{ id: P1, archivedAt: null }]);

    await service.update(
      'course-1',
      { partners: [{ partnerId: P1, type: 'COLLABORATION' }] } as never,
      admin,
    );

    expect(repository.update.mock.calls[0]?.[1].partners).toEqual({
      deleteMany: {},
      create: [{ partnerId: P1, type: 'COLLABORATION', sortOrder: 0 }],
    });
  });

  it('المصفوفة الفارغة تفكّ الشركاء، وغياب الحقل لا يمسّهم', async () => {
    const { repository, service } = partnerService([]);

    await service.update('course-1', { partners: [] } as never, admin);
    await service.update('course-1', { title: 'عنوان' } as never, admin);

    expect(repository.update.mock.calls[0]?.[1].partners).toEqual({ deleteMany: {}, create: [] });
    expect(repository.update.mock.calls[1]?.[1]).not.toHaveProperty('partners');
    expect(repository.findPartnersForLinking).toHaveBeenCalledOnce();
  });

  it('شريك غير موجود ⇒ 404 ولا كتابة', async () => {
    const { repository, service } = partnerService([]);

    await expect(
      service.create({ ...draft, partners: [{ partnerId: P1, type: 'PARTNERSHIP' }] } as never, admin),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('لا يُربط شريك مؤرشف جديد', async () => {
    const { repository, service } = partnerService([{ id: P1, archivedAt: new Date() }]);

    await expect(
      service.update('course-1', { partners: [{ partnerId: P1, type: 'PARTNERSHIP' }] } as never, admin),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('المؤرشف المرتبط سابقاً يبقى عند حفظ المعسكر', async () => {
    const { repository, service } = partnerService([{ id: P1, archivedAt: new Date() }], [P1]);

    await service.update('course-1', { partners: [{ partnerId: P1, type: 'PARTNERSHIP' }] } as never, admin);

    expect(repository.update).toHaveBeenCalledOnce();
  });

  it('المرشد لا يضيف شريكاً — الحقل يُسقَط من إنشائه وتعديله', async () => {
    const { repository, service } = partnerService([{ id: P1, archivedAt: null }]);
    const partners = [{ partnerId: P1, type: 'ACCREDITATION' }];

    await service.create({ ...draft, partners } as never, mentor);
    await service.update('course-1', { partners } as never, mentor);

    expect(repository.create.mock.calls[0]?.[0]).not.toHaveProperty('partners');
    expect(repository.update.mock.calls[0]?.[1]).not.toHaveProperty('partners');
    expect(repository.findPartnersForLinking).not.toHaveBeenCalled();
  });
});

describe('CoursesService public privacy', () => {
  it('omits private fields from anonymous course lists while preserving public fields', async () => {
    const result = await publicService().service.listPublic({
      page: 1,
      pageSize: 24,
    });

    expectPublicCourse(result.items[0] as object);
  });

  /*
   * سقط اختبار «تفاصيل الدورة العامة» مع حذف `getBySlugOrThrow`: لم يبقَ مسار
   * تفاصيل عام في هذه الخدمة. حجبُ الحقول الخاصة في صفحة المنتج العامة
   * الوحيدة الباقية مغطّى في `bootcamps.service.spec.ts`، وهنا يبقى محروساً
   * على مسار القائمة أعلاه.
   */

  it('keeps private fields in authorized course management lists', async () => {
    const { service } = publicService();

    const result = await service.listAll({
      page: 1,
      pageSize: 24,
      user: admin,
    });

    expect(result.items[0]).toHaveProperty(
      'discordUrl',
      'https://discord.gg/private',
    );
    expect(result.items[0]).toHaveProperty('createdById', 'admin-1');
    expect(result.items[0]).toHaveProperty(
      'streampayProductId',
      'streampay-product-1',
    );
  });
});

/*
 * رُصد في الإنتاج (2026-09-03): مرشد أُسنِد إليه معسكر فتح «إدارة المحتوى»
 * فوجدها فارغة ولم يجد أين يضيف الدروس. السبب أن هذه القائمة كانت تفلتر
 * بـ`createdById` وحده، بينما `ensureCanManageCourse` يقبل `createdById`
 * **أو** `mentorId` — فالمعسكر الذي ينشئه الأدمن ويُسنده لا يطابق الفلتر
 * رغم أن المرشد يملك إدارته. القائمة تُفلتر بشرط الإذن نفسه لا بجزء منه.
 */
describe('CoursesService.listAll — نطاق رؤية المرشد', () => {
  function whereOf(repository: { list: ReturnType<typeof vi.fn> }) {
    const args = repository.list.mock.calls[0]?.[0] as
      | { where?: Record<string, unknown> }
      | undefined;
    return args?.where ?? {};
  }

  it('يرى المرشد ما أنشأه وما أُسنِد إليه', async () => {
    const { repository, service } = publicService();

    await service.listAll({ page: 1, pageSize: 24, user: mentor });

    expect(whereOf(repository)).toMatchObject({
      OR: [{ createdById: 'm1' }, { mentorId: 'm1' }],
    });
  });

  it('لا يُقصر المرشد على ما أنشأه وحده', async () => {
    const { repository, service } = publicService();

    await service.listAll({ page: 1, pageSize: 24, user: mentor });

    expect(whereOf(repository)).not.toHaveProperty('createdById');
  });

  it('لا يُقيَّد الأدمن بمالك', async () => {
    const { repository, service } = publicService();

    await service.listAll({ page: 1, pageSize: 24, user: admin });

    const where = whereOf(repository);
    expect(where).not.toHaveProperty('OR');
    expect(where).not.toHaveProperty('createdById');
  });

  it('تتقاطع فلترة الحالة مع نطاق المرشد ولا تلغيه', async () => {
    const { repository, service } = publicService();

    await service.listAll({
      page: 1,
      pageSize: 24,
      status: 'DRAFT',
      user: mentor,
    });

    expect(whereOf(repository)).toMatchObject({
      status: 'DRAFT',
      OR: [{ createdById: 'm1' }, { mentorId: 'm1' }],
    });
  });
});

/**
 * ⚠️ ثغرة مُصلَحة: `DELETE /courses/:id` مفتوح للمرشد المسنَد، والحذف الناعم
 * يُسقط وصول كل مشترٍ (`studentCourseEntitlementWhere` يشترط `deletedAt: null`).
 * فمرشدٌ لا يملك تغيير سعر المعسكر ولا حالته كان يملك إلغاءه كله على من دفع.
 */
describe('CoursesService.remove — حذف المعسكر', () => {
  function buildRemove(status: string) {
    const repository = { softDelete: vi.fn().mockResolvedValue({ id: 'c1' }) };
    const access = {
      ensureCanManageCourse: vi.fn().mockResolvedValue({ id: 'c1', status }),
    };
    return {
      service: new CoursesService(repository as never, access as never),
      repository,
    };
  }

  it('يمنع المرشد من حذف معسكر منشور', async () => {
    const { service, repository } = buildRemove('PUBLISHED');

    await expect(service.remove('c1', mentor)).rejects.toMatchObject({
      status: 403,
    });
    expect(repository.softDelete).not.toHaveBeenCalled();
  });

  it('يمنع المرشد من حذف معسكر مؤرشف', async () => {
    const { service, repository } = buildRemove('ARCHIVED');

    await expect(service.remove('c1', mentor)).rejects.toMatchObject({
      status: 403,
    });
    expect(repository.softDelete).not.toHaveBeenCalled();
  });

  it('يسمح للمرشد بحذف مسودته', async () => {
    const { service, repository } = buildRemove('DRAFT');

    await service.remove('c1', mentor);

    expect(repository.softDelete).toHaveBeenCalledWith('c1');
  });

  it('يسمح للأدمن بحذف المنشور', async () => {
    const { service, repository } = buildRemove('PUBLISHED');

    await service.remove('c1', admin);

    expect(repository.softDelete).toHaveBeenCalledWith('c1');
  });
});

/**
 * حذف المعسكر كان صامتاً: يختفي من «معسكراتي» فيظنّ المشترك أن اشتراكه ضاع.
 * المشتركون النشطون يُقرؤون قبل الحذف ويُبلَّغون بعده.
 */
describe('CoursesService.remove — إبلاغ المشتركين', () => {
  function buildNotified(options: { notifyFails?: boolean } = {}) {
    const repository = {
      softDelete: vi.fn().mockResolvedValue({ id: 'c1', title: 'معسكر البيانات' }),
    };
    const access = {
      ensureCanManageCourse: vi.fn().mockResolvedValue({ id: 'c1', status: 'PUBLISHED' }),
    };
    const prisma = {
      enrollment: {
        findMany: vi.fn().mockResolvedValue([{ studentId: 's1' }, { studentId: 's2' }]),
      },
    };
    const notifications = {
      createForUsers: options.notifyFails
        ? vi.fn().mockRejectedValue(new Error('db down'))
        : vi.fn().mockResolvedValue(2),
    };
    return {
      service: new CoursesService(
        repository as never,
        access as never,
        prisma as never,
        notifications as never,
      ),
      repository,
      prisma,
      notifications,
    };
  }

  it('يُشعر كل مشترك نشط باسم المعسكر المحذوف', async () => {
    const { service, prisma, notifications } = buildNotified();

    await service.remove('c1', admin);

    expect(prisma.enrollment.findMany.mock.calls[0]![0].where).toMatchObject({
      courseId: 'c1',
      deletedAt: null,
      status: { in: ['ACTIVE', 'COMPLETED'] },
    });
    expect(notifications.createForUsers).toHaveBeenCalledWith(
      ['s1', 's2'],
      expect.objectContaining({
        type: 'COURSE_UPDATE',
        message: expect.stringContaining('معسكر البيانات'),
        data: { courseId: 'c1', reason: 'COURSE_REMOVED' },
      }),
    );
  });

  it('فشل الإشعار لا يُفشل الحذف', async () => {
    const { service, repository } = buildNotified({ notifyFails: true });

    await expect(service.remove('c1', admin)).resolves.toMatchObject({ id: 'c1' });
    expect(repository.softDelete).toHaveBeenCalledWith('c1');
  });
});
