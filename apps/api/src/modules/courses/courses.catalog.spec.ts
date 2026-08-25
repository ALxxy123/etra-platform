import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CoursesService } from './courses.service';

function makeService(overrides: {
  list?: ReturnType<typeof vi.fn>;
  findPublicBySlug?: ReturnType<typeof vi.fn>;
}) {
  const repository = {
    list: overrides.list ?? vi.fn().mockResolvedValue([[], 0]),
    findPublicBySlug: overrides.findPublicBySlug ?? vi.fn(),
  };
  const access = { ensureCanManageCourse: vi.fn() };
  const service = new CoursesService(repository as never, access as never);
  return { service, repository };
}

/**
 * المعسكر `Course` بـ`kind = BOOTCAMP`. بلا فلترة النوع كان يتسرّب إلى
 * كتالوج الدورات في الرئيسية والمتجر والبحث، ويُفتح بصفحة دورة بلا موعد
 * ولا مقاعد ولا زرّ تسجيل صحيح.
 */
describe('CoursesService — فصل المعسكرات عن كتالوج الدورات', () => {
  it('القائمة العامة تطلب الدورات المنشورة وحدها', async () => {
    const list = vi.fn().mockResolvedValue([[], 0]);
    const { service } = makeService({ list });

    await service.listPublic({ page: 1, pageSize: 10 });

    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'PUBLISHED', kind: 'COURSE' }),
      }),
    );
  });

  it('البحث يبقى مقصوراً على الدورات', async () => {
    const list = vi.fn().mockResolvedValue([[], 0]);
    const { service } = makeService({ list });

    await service.listPublic({ page: 1, pageSize: 10, search: 'بايثون' });

    const args = list.mock.calls[0]?.[0] as { where: { kind: string } };
    expect(args.where.kind).toBe('COURSE');
  });

  it('صفحة الدورة العامة ترفض معسكراً — له صفحته الخاصة', async () => {
    const findPublicBySlug = vi.fn().mockResolvedValue({
      id: 'b1',
      slug: 'ai-bootcamp',
      status: 'PUBLISHED',
      kind: 'BOOTCAMP',
    });
    const { service } = makeService({ findPublicBySlug });

    await expect(service.getBySlugOrThrow('ai-bootcamp')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('صفحة الدورة العامة تقبل دورة منشورة', async () => {
    const findPublicBySlug = vi.fn().mockResolvedValue({
      id: 'c1',
      slug: 'intro-python',
      status: 'PUBLISHED',
      kind: 'COURSE',
      discordUrl: 'https://discord.gg/secret',
      createdById: 'admin-1',
      streampayProductId: 'prod_1',
    });
    const { service } = makeService({ findPublicBySlug });

    const course = await service.getBySlugOrThrow('intro-python');

    expect(course.slug).toBe('intro-python');
    // الحقول الخاصة لا تُسرَّب في المسار العام.
    expect(course).not.toHaveProperty('discordUrl');
    expect(course).not.toHaveProperty('streampayProductId');
  });

  it('الرفض مقصور على المعسكر صراحةً — لا على كل ما ليس COURSE', async () => {
    // `kind` له قيمة افتراضية في القاعدة فلا يكون فارغاً، لكن الحارس يجب
    // ألّا يحجب دورة لمجرّد غياب الحقل في صفّ قديم أو تجهيزة اختبار.
    const findPublicBySlug = vi
      .fn()
      .mockResolvedValue({ id: 'c3', slug: 'legacy', status: 'PUBLISHED' });
    const { service } = makeService({ findPublicBySlug });

    await expect(service.getBySlugOrThrow('legacy')).resolves.toMatchObject({
      slug: 'legacy',
    });
  });

  it('المسودّة تبقى محجوبة عن العامة', async () => {
    const findPublicBySlug = vi
      .fn()
      .mockResolvedValue({ id: 'c2', slug: 'draft', status: 'DRAFT', kind: 'COURSE' });
    const { service } = makeService({ findPublicBySlug });

    await expect(service.getBySlugOrThrow('draft')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
