import { ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { createGuidanceDomainSchema, updateGuidanceDomainSchema } from '@etra/validators';
import type { PrismaService } from '../../../database/prisma/prisma.service';
import { GuidanceDomainsService } from './domains.service';

function fixture() {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ id: 'domain' }]),
    guidanceDomain: { create: vi.fn().mockResolvedValue({ id: 'domain', name: 'هندسة البرمجيات' }), update: vi.fn().mockResolvedValue({ id: 'domain' }) },
    guidanceTrack: { count: vi.fn().mockResolvedValue(0) },
    guidanceAudit: { create: vi.fn() },
  };
  const prisma = { $transaction: vi.fn((work: (client: typeof tx) => unknown) => work(tx)) };
  return { tx, service: new GuidanceDomainsService(prisma as unknown as PrismaService) };
}

describe('editable guidance domains', () => {
  it('accepts new taxonomy names without adding an enum and validates slug', () => {
    expect(createGuidanceDomainSchema.safeParse({ slug: 'software-engineering', name: 'هندسة البرمجيات' }).success).toBe(true);
    expect(createGuidanceDomainSchema.safeParse({ slug: '../unsafe', name: 'اسم' }).success).toBe(false);
    expect(updateGuidanceDomainSchema.safeParse({}).success).toBe(false);
    expect(updateGuidanceDomainSchema.parse({ name: 'اسم جديد' })).toEqual({ name: 'اسم جديد' });
  });

  it('creates a domain and audit in one transaction', async () => {
    const f = fixture();
    await f.service.create({ slug: 'software-engineering', name: 'هندسة البرمجيات' }, 'admin');
    expect(f.tx.guidanceAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({ actorId: 'admin', action: 'catalog.domain.create', entityId: 'domain' }) });
  });

  it('refuses archiving while live tracks reference the domain', async () => {
    const f = fixture();
    f.tx.guidanceTrack.count.mockResolvedValue(1);
    await expect(f.service.archive('domain', 'اختبار الأرشفة', 'admin')).rejects.toBeInstanceOf(ConflictException);
    expect(f.tx.guidanceDomain.update).not.toHaveBeenCalled();
    expect(f.tx.guidanceAudit.create).not.toHaveBeenCalled();
  });

  it('returns a non-disclosing missing domain response and does not write', async () => {
    const f = fixture();
    f.tx.$queryRaw.mockResolvedValue([]);
    await expect(f.service.update('unknown', { name: 'اسم جديد' }, 'admin')).rejects.toBeInstanceOf(NotFoundException);
    expect(f.tx.guidanceDomain.update).not.toHaveBeenCalled();
  });
});
