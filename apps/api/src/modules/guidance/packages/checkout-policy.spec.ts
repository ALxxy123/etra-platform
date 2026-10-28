import { describe, expect, it, vi } from 'vitest';
import { GUIDANCE_LAB_POLICY } from '@etra/validators';
import { GuidancePackagesPrismaRepository } from './packages.prisma.repository';
import { GuidanceEnrollmentService } from './enrollment.service';
import type { PrismaService } from '../../../database/prisma/prisma.service';
import type { GuidancePackagesRepository } from './packages.repository';
import type { PaymentsService } from '../../payments/payments.service';
import type { SettingsService } from '../../settings/settings.service';

const now = new Date('2026-10-26T09:00:00.000Z');
const input = {
  userId: 'student', trackId: 'track', packageId: 'package', checkoutKey: 'checkout',
  now, holdUntil: new Date(now.getTime() + 30 * 60_000),
};

function fixture(options: { workspace?: boolean; tier?: 'BASIC' | 'ULTIMATE' } = {}) {
  const entitlements = [
    { key: 'mentor.sessions.total', value: 2 },
    ...(options.workspace === false ? [] : [{ key: 'labs.workspace_access', value: 1 }]),
  ];
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi.fn().mockResolvedValue([{ id: 'track', title: 'Backend', family: 'PROGRAMMING', enrollmentCapacity: null }]),
    guidanceTrack: { findUnique: vi.fn().mockResolvedValue({ launchState: 'OPEN', emergencyDisabled: false }) },
    guidanceTrackVersion: { findFirst: vi.fn().mockResolvedValue({ id: 'track-version' }) },
    guidancePackage: { findFirst: vi.fn().mockResolvedValue({ id: 'package', name: 'Basic', tier: options.tier ?? 'BASIC', versions: [{ id: 'version', billingModel: 'MONTHLY', perTrackPrices: [], price: 349, domainPrices: [], entitlements }] }) },
    guidanceEnrollment: {
      findUnique: vi.fn().mockResolvedValue(null), findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'new-enrollment' }), update: vi.fn(),
    },
    guidanceAssessmentResult: { findFirst: vi.fn().mockResolvedValue(null) },
  };
  const prisma = { $transaction: (fn: (client: unknown) => unknown) => fn(tx) } as unknown as PrismaService;
  return { tx, repo: new GuidancePackagesPrismaRepository(prisma) };
}

describe('lab policy acceptance before a checkout hold', () => {
  it('requires consent for workspace added only by the exact track offer', async () => {
    const { repo, tx } = fixture({ workspace: false });
    const trackId = '37a91c11-1529-4dd2-95d6-104e32de0e40';
    tx.$queryRaw.mockResolvedValue([{ id: trackId, title: 'UI/UX', family: 'DESIGN', enrollmentCapacity: null }]);
    tx.guidancePackage.findFirst.mockResolvedValue({ id: 'package', name: 'Basic', tier: 'BASIC', versions: [{ id: 'version', billingModel: 'MONTHLY', price: 349, domainPrices: [], perTrackPrices: [],
      entitlements: [{ key: 'mentor.sessions.total', value: 2 }], perTrackOffers: [{ trackId, price: 450, entitlements: [{ key: 'mentor.sessions.total', value: 4 }, { key: 'labs.workspace_access', value: 1 }] }],
    }] } as never);
    await expect(repo.openCheckout({ ...input, trackId })).resolves.toEqual({ ok: false, reason: 'LAB_POLICY_REQUIRED' });
    expect(tx.guidanceEnrollment.create).not.toHaveBeenCalled();
    await expect(repo.openCheckout({ ...input, trackId, labPolicyVersion: GUIDANCE_LAB_POLICY.version })).resolves.toMatchObject({ ok: true, checkout: { price: 450 } });
    expect(tx.guidanceEnrollment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ price: 450,
      entitlementSnapshot: [{ key: 'mentor.sessions.total', value: 4 }, { key: 'labs.workspace_access', value: 1 }],
    }) }));
  });

  it.each([undefined, 'stale-policy'])('rejects missing or stale consent (%s) before replacing an old checkout or creating a hold', async (labPolicyVersion) => {
    const { repo, tx } = fixture();
    await expect(repo.openCheckout({ ...input, labPolicyVersion })).resolves.toEqual({ ok: false, reason: 'LAB_POLICY_REQUIRED' });
    expect(tx.guidanceEnrollment.create).not.toHaveBeenCalled();
    expect(tx.guidanceEnrollment.update).not.toHaveBeenCalled();
  });

  it('stores the exact server policy text, version and server acceptance time on the new enrollment', async () => {
    const { repo, tx } = fixture();
    await expect(repo.openCheckout({ ...input, labPolicyVersion: GUIDANCE_LAB_POLICY.version })).resolves.toMatchObject({ ok: true });
    expect(tx.guidanceEnrollment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      labPolicyAcceptance: { version: GUIDANCE_LAB_POLICY.version, acceptedAt: now.toISOString(), text: [...GUIDANCE_LAB_POLICY.paragraphs] },
      entitlementSnapshot: expect.arrayContaining([{ key: 'labs.workspace_access', value: 1 }]),
    }) }));
  });

  it('keeps offers without workspace access compatible and never inserts implied consent', async () => {
    const { repo, tx } = fixture({ workspace: false });
    await expect(repo.openCheckout(input)).resolves.toMatchObject({ ok: true });
    expect(tx.guidanceEnrollment.create.mock.calls[0]?.[0].data).not.toHaveProperty('labPolicyAcceptance');
  });

  it('rejects a direct checkout for a full Ultimate offer while its required services are unavailable', async () => {
    const { repo, tx } = fixture({ tier: 'ULTIMATE' });
    await expect(repo.openCheckout({ ...input, labPolicyVersion: GUIDANCE_LAB_POLICY.version })).resolves.toEqual({ ok: false, reason: 'PACKAGE_UNAVAILABLE' });
    expect(tx.guidanceEnrollment.create).not.toHaveBeenCalled();
  });

  it('does not call the payment provider when the repository refuses the policy', async () => {
    const repo = { openCheckout: vi.fn().mockResolvedValue({ ok: false, reason: 'LAB_POLICY_REQUIRED' }) } as unknown as GuidancePackagesRepository;
    const createProductPayment = vi.fn();
    const service = new GuidanceEnrollmentService(repo, { createProductPayment } as unknown as PaymentsService,
      { get: vi.fn().mockResolvedValue(30) } as unknown as SettingsService);
    await expect(service.checkout('student', { packageId: 'package', trackId: 'track', checkoutKey: 'key' })).rejects.toMatchObject({ status: 422 });
    expect(createProductPayment).not.toHaveBeenCalled();
  });
});
