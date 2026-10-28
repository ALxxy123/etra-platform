import { describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../../../database/prisma/prisma.service';
import { GuidanceAccessService } from './guidance-access.service';

const now = new Date('2026-10-27T12:00:00Z');
const student = { id: 'student', role: 'STUDENT' };
function setup(options: { launch?: string; emergency?: boolean; origin?: string; status?: string; end?: Date; revoked?: boolean; mentor?: boolean; owner?: string } = {}) {
  const enrollment = { id: 'enrollment', userId: options.owner ?? 'student', trackId: 'track', accessOrigin: options.origin ?? 'INTERNAL_GRANT', status: options.status ?? 'ACTIVE', startsAt: new Date('2026-10-01'), endsAt: options.end ?? new Date('2026-11-01') };
  const track = { id: 'track', launchState: options.launch ?? 'PRIVATE', emergencyDisabled: options.emergency ?? false };
  const prisma = {
    $queryRaw: vi.fn(async (parts: TemplateStringsArray) => {
      const sql = parts.join(' ');
      if (sql.includes('guidance_tracks')) return [track];
      if (sql.includes('guidance_access_grants')) return options.revoked ? [] : [{ startsAt: new Date('2026-10-01'), endsAt: enrollment.endsAt }];
      if (sql.includes('guidance_enrollments')) return [enrollment];
      return [];
    }),
    guidanceMentorTrack: { count: vi.fn(async () => options.mentor ? 1 : 0) },
    guidanceLabAssignment: { count: vi.fn(async () => 0) },
    networkLabAssignment: { count: vi.fn(async () => 0) },
    guidanceMentorAssignment: { count: vi.fn(async () => options.mentor ? 1 : 0) },
  } as unknown as PrismaService;
  return new GuidanceAccessService(prisma);
}

describe('private Guidance live access', () => {
  it('hides private tracks from anonymous visitors', async () => {
    expect(await setup().visibleTrackIds(undefined, now)).toEqual([]);
  });
  it('allows exact active grant without admin role', async () => {
    await expect(setup().assertEnrollment(student, 'enrollment', true, now)).resolves.toBeUndefined();
  });
  it('revocation immediately denies both content and writes', async () => {
    await expect(setup({ revoked: true }).assertEnrollment(student, 'enrollment', false, now)).rejects.toBeInstanceOf(NotFoundException);
    await expect(setup({ revoked: true }).assertEnrollment(student, 'enrollment', true, now)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('permits three-day read grace but no new services', async () => {
    const access = setup({ origin: 'PURCHASE', end: new Date('2026-10-26T12:00:00Z') });
    await expect(access.assertEnrollment(student, 'enrollment', false, now)).resolves.toBeUndefined();
    await expect(access.assertEnrollment(student, 'enrollment', true, now)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('denies content at the exact grace boundary', async () => {
    await expect(setup({ origin: 'PURCHASE', end: new Date('2026-10-24T12:00:00Z') }).assertEnrollment(student, 'enrollment', false, now)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('does not extend an administrative grant beyond its exact end', async () => {
    await expect(setup({ end: now }).assertEnrollment(student, 'enrollment', false, now)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('an active grant cannot override frozen or withdrawn enrollment state', async () => {
    await expect(setup({ status: 'PAUSED' }).assertEnrollment(student, 'enrollment', true, now)).rejects.toBeInstanceOf(NotFoundException);
    await expect(setup({ status: 'CANCELLED' }).assertEnrollment(student, 'enrollment', false, now)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('does not expose preparatory content to a grant', async () => {
    await expect(setup({ launch: 'PREPARATION' }).assertEnrollment(student, 'enrollment', false, now)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('closing new sales preserves current learner rights', async () => {
    const access = setup({ launch: 'CLOSED' });
    await expect(access.assertEnrollment(student, 'enrollment', true, now)).resolves.toBeUndefined();
    await expect(access.assertTrack(student, 'track', { purchase: true }, now)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('emergency suspension stops current content too', async () => {
    await expect(setup({ emergency: true }).assertEnrollment(student, 'enrollment', false, now)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('public opening does not bypass enrollment ownership', async () => {
    await expect(setup({ launch: 'OPEN', owner: 'another' }).assertEnrollment(student, 'enrollment', false, now)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('author track assignment cannot authorize another mentor student', async () => {
    await expect(setup().assertEnrollment({ id: 'mentor', role: 'MENTOR' }, 'enrollment', false, now)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('allows own expired paid account to manage renewal without restoring content', async () => {
    const access = setup({ origin: 'PURCHASE', status: 'EXPIRED', end: new Date('2026-09-01') });
    await expect(access.assertEnrollment(student, 'enrollment', true, now, true)).resolves.toBeUndefined();
    await expect(access.assertEnrollment(student, 'enrollment', false, now)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('keeps admin recovery possible', async () => {
    await expect(setup({ emergency: true }).assertEnrollment({ id: 'admin', role: 'ADMIN' }, 'enrollment', true, now)).resolves.toBeUndefined();
  });
  it('emergency suspension also blocks paid renewal management', async () => {
    await expect(setup({ origin: 'PURCHASE', emergency: true }).assertEnrollment(student, 'enrollment', true, now, true)).rejects.toBeInstanceOf(NotFoundException);
  });
});
