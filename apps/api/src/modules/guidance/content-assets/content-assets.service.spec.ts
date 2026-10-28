import { describe, expect, it, vi } from 'vitest';
import { NotFoundException, ConflictException } from '@nestjs/common';
import type { PrismaService } from '../../../database/prisma/prisma.service';
import type { GuidanceAccessService } from '../core/guidance-access.service';
import { GuidanceContentAssetsService, cloneContentAssetsInTx } from './content-assets.service';

const versionId = 'version';
const actor = { id: 'student', role: 'STUDENT' };
function fixture(overrides: Record<string, unknown> = {}) {
  const asset = { id: 'asset', versionId, milestoneKey: null, fileName: 'file.pdf', contentType: 'application/pdf', visibility: 'LEARNER', sizeBytes: 8, data: Buffer.from('%PDF-1.7'), ...overrides };
  const prisma = { $queryRaw: vi.fn(async () => [asset]), guidanceEnrollment: { findFirst: vi.fn(async () => ({ trackVersionId: versionId })) }, guidanceMilestoneProgress: { count: vi.fn(async () => 1) }, guidanceTrackVersion: { findUnique: vi.fn(async () => ({ trackId: 'track' })) }, guidanceMentorTrack: { count: vi.fn(async () => 1) } };
  const access = { assertEnrollment: vi.fn(async () => {}), assertTrack: vi.fn(async () => {}) };
  return { service: new GuidanceContentAssetsService(prisma as unknown as PrismaService, access as unknown as GuidanceAccessService), prisma, access };
}

describe('protected teaching asset object authorization', () => {
  it('copies a separate immutable snapshot into a new draft and records its source', async () => {
    const tx = { $executeRaw: vi.fn(async () => 2), guidanceAudit: { create: vi.fn(async () => ({})) } };
    await cloneContentAssetsInTx(tx as never, 'source', 'target', 'admin');
    expect(tx.$executeRaw).toHaveBeenCalledOnce();
    expect(tx.guidanceAudit.create).toHaveBeenCalledWith({ data: { actorId: 'admin', action: 'content.asset.clone', entityType: 'track_version', entityId: 'target', metadata: { sourceVersionId: 'source', files: 2 } } });
  });
  it('revalidates exact student enrollment on every read', async () => {
    const { service, access } = fixture();
    await service.download(actor, 'asset', 'enrollment');
    await service.download(actor, 'asset', 'enrollment');
    expect(access.assertEnrollment).toHaveBeenCalledTimes(2);
    expect(access.assertEnrollment).toHaveBeenCalledWith(actor, 'enrollment', false);
    access.assertEnrollment.mockRejectedValueOnce(new NotFoundException());
    await expect(service.download(actor, 'asset', 'enrollment')).rejects.toBeInstanceOf(NotFoundException);
  });
  it('hides staff reference material even from an active student', async () => {
    const { service, access } = fixture({ visibility: 'STAFF' });
    await expect(service.download(actor, 'asset', 'enrollment')).rejects.toBeInstanceOf(NotFoundException);
    expect(access.assertEnrollment).not.toHaveBeenCalled();
  });
  it('does not let one enrollment read a different content version', async () => {
    const { service } = fixture({ versionId: 'other-version' });
    await expect(service.download(actor, 'asset', 'enrollment')).rejects.toBeInstanceOf(NotFoundException);
  });
  it('requires an unlocked in-plan stage for a stage asset', async () => {
    const { service, prisma } = fixture({ milestoneKey: 'm1' });
    prisma.guidanceMilestoneProgress.count.mockResolvedValue(0);
    await expect(service.download(actor, 'asset', 'enrollment')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.guidanceMilestoneProgress.count).toHaveBeenCalledWith({ where: { enrollmentId: 'enrollment', milestone: { key: 'm1', versionId }, inPlan: true, status: { not: 'LOCKED' } } });
  });
  it('requires exact core track authorship and rejects lab-only authors', async () => {
    const { service, prisma } = fixture();
    prisma.guidanceMentorTrack.count.mockResolvedValue(0);
    await expect(service.download({ id: 'mentor', role: 'MENTOR' }, 'asset')).rejects.toBeInstanceOf(NotFoundException);
  });
  it('cannot append files after publication, even when upload won the version lock', async () => {
    const { service, prisma } = fixture();
    const tx = { $queryRaw: vi.fn(async () => [{ id: versionId, trackId: 'track', status: 'PUBLISHED' }]) };
    Object.assign(prisma, { $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(tx) });
    await expect(service.upload({ id: 'admin', role: 'ADMIN' }, versionId, { buffer: Buffer.from('%PDF-1.7'), originalname: 'file.pdf' }, 'LEARNER')).rejects.toBeInstanceOf(ConflictException);
  });
});
