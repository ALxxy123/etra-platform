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

describe('CoursesService public privacy', () => {
  it('omits private fields from anonymous course lists while preserving public fields', async () => {
    const result = await publicService().service.listPublic({
      page: 1,
      pageSize: 24,
    });

    expectPublicCourse(result.items[0] as object);
  });

  it('omits private fields from anonymous course details while preserving public fields', async () => {
    const { repository, service } = publicService();

    const result = await service.getBySlugOrThrow('product-foundations');

    expectPublicCourse(result);
    expect(repository.findPublicBySlug).toHaveBeenCalledWith(
      'product-foundations',
    );
    expect(repository.findBySlug).not.toHaveBeenCalled();
  });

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
