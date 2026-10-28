import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { guidanceVersionContentSchema } from '@etra/validators';
import type { PrismaService } from '../../../database/prisma/prisma.service';
import { GuidanceCatalogAuthoringService } from './catalog-authoring.service';
import { assertAuthorInTx } from './catalog.prisma.repository';
import type { GuidanceCatalogService } from './catalog.service';

function fixture(assigned = true) {
  const prisma = {
    guidanceTrack: { findFirst: vi.fn().mockResolvedValue(assigned ? { id: 'track' } : null), findMany: vi.fn().mockResolvedValue(assigned ? [{ id: 'track' }] : []), count: vi.fn().mockResolvedValue(assigned ? 1 : 0) },
    guidanceTrackVersion: { findUnique: vi.fn().mockResolvedValue({ trackId: 'track' }) },
  };
  const catalog = { getVersion: vi.fn().mockResolvedValue({ id: 'version' }), saveContent: vi.fn(), createNextVersion: vi.fn(), transition: vi.fn(), listTracks: vi.fn().mockResolvedValue([{ id: 'track' }, { id: 'other' }]), listSkills: vi.fn() };
  return { prisma, catalog, service: new GuidanceCatalogAuthoringService(prisma as unknown as PrismaService, catalog as unknown as GuidanceCatalogService) };
}

describe('assigned mentor content authoring', () => {
  it('lists assigned track drafts and excludes other tracks', async () => {
    const f = fixture();
    expect(await f.service.tracks('mentor-user')).toEqual([{ id: 'track' }]);
    expect(f.prisma.guidanceTrack.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ mentors: { some: { mentor: expect.objectContaining({ userId: 'mentor-user', status: 'ACTIVE' }) } } }) }));
  });

  it('denies unassigned version reads and writes before touching content', async () => {
    const f = fixture(false);
    await expect(f.service.version('mentor-user', 'version')).rejects.toBeInstanceOf(NotFoundException);
    await expect(f.service.save('mentor-user', 'version', guidanceVersionContentSchema.parse({}))).rejects.toBeInstanceOf(NotFoundException);
    await expect(f.service.submit('mentor-user', 'version')).rejects.toBeInstanceOf(NotFoundException);
    expect(f.catalog.getVersion).not.toHaveBeenCalled();
    expect(f.catalog.saveContent).not.toHaveBeenCalled();
    expect(f.catalog.transition).not.toHaveBeenCalled();
  });

  it('submits only for review and passes transaction authorization scope', async () => {
    const f = fixture();
    await f.service.submit('mentor-user', 'version');
    expect(f.catalog.transition).toHaveBeenCalledWith('version', { action: 'SUBMIT' }, 'mentor-user', true);
    await f.service.createVersion('mentor-user', 'track');
    expect(f.catalog.createNextVersion).toHaveBeenCalledWith('track', 'mentor-user', true);
  });

  it('rechecks membership after acquiring the same lock as administrative revocation', async () => {
    const events: string[] = [];
    const tx = {
      guidanceMentor: { findUnique: vi.fn().mockResolvedValue({ id: 'mentor-profile' }) },
      $executeRaw: vi.fn().mockImplementation(async () => { events.push('locked'); return 0; }),
      guidanceMentorTrack: { findFirst: vi.fn().mockImplementation(async () => { events.push('rechecked'); return null; }) },
    };
    await expect(assertAuthorInTx(tx as unknown as Prisma.TransactionClient, 'mentor-user', 'track')).rejects.toBeInstanceOf(NotFoundException);
    expect(events).toEqual(['locked', 'rechecked']);
    expect(tx.guidanceMentorTrack.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ mentorId: 'mentor-profile', trackId: 'track', mentor: expect.objectContaining({ status: 'ACTIVE' }) }) }));
  });
});
