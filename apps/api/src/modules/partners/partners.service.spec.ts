import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { PartnersService } from './partners.service';

const stored = {
  id: 'p1',
  slug: 'uni-a',
  name: 'جامعة أ',
  logoUrl: null,
  websiteUrl: null,
  bio: null,
  publishedAt: new Date('2026-09-01T00:00:00Z'),
  archivedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function build(overrides: Record<string, unknown> = {}) {
  const repository = {
    listAll: vi.fn().mockResolvedValue([]),
    findById: vi.fn().mockResolvedValue(stored),
    findBySlug: vi.fn().mockResolvedValue(null),
    create: vi.fn().mockImplementation((data) => Promise.resolve({ ...stored, ...data })),
    update: vi.fn().mockImplementation((_id, data) => Promise.resolve({ ...stored, ...data })),
    ...overrides,
  };
  const bootcamps = { listPublished: vi.fn().mockResolvedValue([]) };
  return {
    repository,
    bootcamps,
    service: new PartnersService(repository as never, bootcamps as never),
  };
}

describe('PartnersService', () => {
  it('ينشئ الشريك ويترجم published إلى publishedAt', async () => {
    const { repository, service } = build();

    await service.create({ name: 'جامعة أ', slug: 'uni-a', published: true });

    const data = repository.create.mock.calls[0]?.[0];
    expect(data).not.toHaveProperty('published');
    expect(data.publishedAt).toBeInstanceOf(Date);
  });

  it('غير المنشور يُنشأ بلا publishedAt', async () => {
    const { repository, service } = build();

    await service.create({ name: 'جامعة أ', slug: 'uni-a' });

    expect(repository.create.mock.calls[0]?.[0].publishedAt).toBeNull();
  });

  it('slug مكرّر ⇒ 409 قبل الإدراج', async () => {
    const { repository, service } = build({ findBySlug: vi.fn().mockResolvedValue(stored) });

    await expect(service.create({ name: 'ب', slug: 'uni-a' })).rejects.toBeInstanceOf(ConflictException);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('سباق التفرّد (P2002) ⇒ 409 لا 500', async () => {
    const { service } = build({
      create: vi.fn().mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'test' }),
      ),
    });

    await expect(service.create({ name: 'ب', slug: 'uni-b' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('إعادة النشر لا تقدّم تاريخ النشر الأول', async () => {
    const { repository, service } = build();

    await service.update('p1', { published: true });

    expect(repository.update.mock.calls[0]?.[1].publishedAt).toBe(stored.publishedAt);
  });

  it('إلغاء النشر يفرّغ publishedAt، والتعديل بلا published لا يمسّه', async () => {
    const { repository, service } = build();

    await service.update('p1', { published: false });
    await service.update('p1', { name: 'جامعة أ المحدّثة' });

    expect(repository.update.mock.calls[0]?.[1].publishedAt).toBeNull();
    expect(repository.update.mock.calls[1]?.[1]).not.toHaveProperty('publishedAt');
  });

  it('الأرشفة تختم archivedAt، وتكرارها لا يغيّر الختم', async () => {
    const { repository, service } = build();
    await service.archive('p1');
    expect(repository.update.mock.calls[0]?.[1].archivedAt).toBeInstanceOf(Date);

    const archived = { ...stored, archivedAt: new Date('2026-09-02T00:00:00Z') };
    const again = build({ findById: vi.fn().mockResolvedValue(archived) });
    await expect(again.service.archive('p1')).resolves.toBe(archived);
    expect(again.repository.update).not.toHaveBeenCalled();
  });

  it('شريك غير موجود ⇒ 404', async () => {
    const { service } = build({ findById: vi.fn().mockResolvedValue(null) });

    await expect(service.update('ghost', { name: 'x' })).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('الصفحة العامة', () => {
    it('المنشور تُعاد جهته ومعسكراته المصفّاة به', async () => {
      const { bootcamps, service } = build({ findBySlug: vi.fn().mockResolvedValue(stored) });

      const page = await service.getPublicPage('uni-a');

      expect(bootcamps.listPublished).toHaveBeenCalledWith({ partnerId: 'p1' });
      expect(page.partner).toEqual({
        id: 'p1',
        slug: 'uni-a',
        name: 'جامعة أ',
        logoUrl: null,
        websiteUrl: null,
        bio: null,
      });
    });

    it('غير المنشور والمؤرشف ⇒ 404', async () => {
      for (const partner of [
        { ...stored, publishedAt: null },
        { ...stored, archivedAt: new Date() },
      ]) {
        const { service } = build({ findBySlug: vi.fn().mockResolvedValue(partner) });
        await expect(service.getPublicPage('uni-a')).rejects.toBeInstanceOf(NotFoundException);
      }
    });
  });
});

describe('PartnersService.listPublished', () => {
  it('يعيد قائمة المستودع العامة كما هي', async () => {
    const rows = [{ id: 'p1', slug: 'uni-a', name: 'جامعة أ', logoUrl: null, websiteUrl: null, bio: null, bootcampCount: 2 }];
    const { service } = build({ listPublished: vi.fn().mockResolvedValue(rows) });

    await expect(service.listPublished()).resolves.toBe(rows);
  });
});
