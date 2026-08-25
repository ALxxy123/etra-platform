import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CategoriesService } from './categories.service';

function makeService(overrides: Record<string, unknown> = {}) {
  const repository = {
    list: vi.fn().mockResolvedValue([]),
    findById: vi.fn().mockResolvedValue({ id: 'cat-1', name: 'برمجة', slug: 'programming' }),
    findBySlug: vi.fn().mockResolvedValue(null),
    countCourses: vi.fn().mockResolvedValue(0),
    create: vi.fn().mockImplementation((data) => Promise.resolve({ id: 'new', ...data })),
    update: vi.fn().mockImplementation((id, data) => Promise.resolve({ id, ...data })),
    ...overrides,
  };
  return { service: new CategoriesService(repository as never), repository };
}

describe('CategoriesService', () => {
  it('يرفض slug مستعملاً بـ409 لا 500', async () => {
    const { service } = makeService({
      findBySlug: vi.fn().mockResolvedValue({ id: 'other', slug: 'programming' }),
    });

    await expect(
      service.create({ name: 'برمجة', slug: 'programming', order: 0 }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('يسمح للتصنيف بالاحتفاظ بـslug نفسه عند التعديل', async () => {
    const { service, repository } = makeService({
      findBySlug: vi.fn().mockResolvedValue({ id: 'cat-1', slug: 'programming' }),
    });

    await service.update('cat-1', { slug: 'programming', name: 'برمجة وتطوير' });

    expect(repository.update).toHaveBeenCalled();
  });

  it('يرمي 404 لتصنيف غير موجود', async () => {
    const { service } = makeService({ findById: vi.fn().mockResolvedValue(null) });

    await expect(service.update('missing', { name: 'x' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  /**
   * `categoryId` علاقة اختيارية، فالحذف لا يرتدّ من قاعدة البيانات بل يترك
   * دورات بمجال معلَّق يختفي من بطاقاتها بلا أن يلاحظ أحد.
   */
  it('يمنع حذف تصنيف تستعمله دورات ويسمّي عددها', async () => {
    const { service } = makeService({ countCourses: vi.fn().mockResolvedValue(3) });

    await expect(service.remove('cat-1')).rejects.toBeInstanceOf(BadRequestException);
  });

  /**
   * القيد فريد على كل الصفوف لا على الحيّة وحدها، فترك الـslug كما هو يجعل
   * إعادة استعماله لاحقاً ترتدّ 500 — عطل تكرّر في هذا المشروع من قبل.
   */
  it('الحذف الناعم يحرّر الـslug بإعادة تسميته', async () => {
    const { service, repository } = makeService();

    await service.remove('cat-1');

    const call = (repository.update as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call).toBeDefined();
    const data = call![1] as { deletedAt: Date; slug: string };
    expect(data.deletedAt).toBeInstanceOf(Date);
    expect(data.slug).toMatch(/^programming-deleted-/);
    expect(data.slug).not.toBe('programming');
  });
});
