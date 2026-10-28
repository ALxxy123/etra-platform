import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../database/prisma/prisma.service';
import type { GuidanceEntitlementLedger } from '../packages/entitlement-ledger.service';
import { GuidanceAccessGrantsService } from './access-grants.service';
import { createGuidanceAccessGrantSchema, updateGuidanceTrackLaunchSchema } from './access-grants.dto';

const input = () => ({
  userId: randomUUID(), trackId: randomUUID(), packageVersionId: randomUUID(), requestKey: randomUUID(),
  startsAt: '2027-01-01T00:00:00+03:00', endsAt: '2027-02-01T00:00:00+03:00', reason: 'INTERNAL_TEST',
});

describe('administrative trial grant contract', () => {
  it('requires explicit account, track, immutable offer version, dates, reason and idempotency key', () => {
    expect(createGuidanceAccessGrantSchema.safeParse(input()).success).toBe(true);
    for (const key of ['userId', 'trackId', 'packageVersionId', 'requestKey', 'startsAt', 'endsAt', 'reason']) {
      const candidate: Record<string, unknown> = input();
      delete candidate[key];
      expect(createGuidanceAccessGrantSchema.safeParse(candidate).success, key).toBe(false);
    }
  });

  it('rejects reversed dates, ambiguous local dates, unsupported fields and financial parameters', () => {
    const value = input();
    expect(createGuidanceAccessGrantSchema.safeParse({ ...value, endsAt: value.startsAt }).success).toBe(false);
    expect(createGuidanceAccessGrantSchema.safeParse({ ...value, startsAt: '2027-01-01T00:00:00' }).success).toBe(false);
    expect(createGuidanceAccessGrantSchema.safeParse({ ...value, paidAt: value.startsAt }).success).toBe(false);
    expect(createGuidanceAccessGrantSchema.safeParse({ ...value, role: 'ADMIN' }).success).toBe(false);
  });

  it('launch is independent of content lifecycle and always carries an explicit emergency decision and reason', () => {
    for (const launchState of ['PREPARATION', 'PRIVATE', 'OPEN', 'ENROLLMENT_PAUSED']) {
      expect(updateGuidanceTrackLaunchSchema.safeParse({ launchState, emergencyDisabled: false, reason: 'اعتماد إداري' }).success).toBe(true);
    }
    expect(updateGuidanceTrackLaunchSchema.safeParse({ launchState: 'PUBLISHED', emergencyDisabled: false, reason: 'اعتماد إداري' }).success).toBe(false);
    expect(updateGuidanceTrackLaunchSchema.safeParse({ launchState: 'PRIVATE', reason: 'اعتماد إداري' }).success).toBe(false);
  });

  it('does not start a transaction for an expired grant interval', async () => {
    const prisma = { $transaction: vi.fn() } as unknown as PrismaService;
    const service = new GuidanceAccessGrantsService(prisma, {} as GuidanceEntitlementLedger);
    await expect(service.create(randomUUID(), { ...input(), startsAt: '2020-01-01T00:00:00Z', endsAt: '2020-02-01T00:00:00Z' })).rejects.toThrow('نهاية المنح');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
