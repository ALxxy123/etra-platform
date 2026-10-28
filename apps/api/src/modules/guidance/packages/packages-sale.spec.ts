import { describe, expect, it, vi } from 'vitest';
import { GUIDANCE_LAB_POLICY } from '@etra/validators';
import { GuidancePackagesService } from './packages.service';
import type { GuidancePackagesRepository } from './packages.repository';
import type { NotificationsService } from '../../notifications/notifications.service';
import type { GuidanceAccessService } from '../core/guidance-access.service';

const base = {
  id: 'basic', slug: 'basic', name: 'Basic', tier: 'BASIC', description: null,
  version: {
    billingModel: 'MONTHLY', price: 349, domainPrices: [], durationWeeks: 4, currency: 'SAR',
    summary: 'خطة ومرشد وممارسة', outcome: 'مشروع مصغر',
    entitlements: [{ key: 'mentor.sessions.total', value: 2 }],
  },
};

describe('public sale contract', () => {
  it('exposes versioned disclosure and flags workspace offers, without silently selling unavailable services', async () => {
    const workspace = { ...base, id: 'workspace', version: { ...base.version, entitlements: [...base.version.entitlements, { key: 'labs.workspace_access', value: 1 }] } };
    const repo = {
      listOnSale: vi.fn().mockResolvedValue([
        base, workspace,
        { ...base, id: 'ultimate', tier: 'ULTIMATE' },
        { ...base, id: 'fake-compute', version: { ...base.version, entitlements: [...base.version.entitlements, { key: 'labs.credit_limit', value: 600 }] } },
      ]),
      trackSeats: vi.fn().mockResolvedValue([{ id: 'track', slug: 'backend', title: 'Backend', family: 'PROGRAMMING', capacity: 10, used: 0 }]),
    } as unknown as GuidancePackagesRepository;
    const service = new GuidancePackagesService(repo, {} as NotificationsService, { visibleTrackIds: async () => ['track'], visiblePackageIds: async () => null } as unknown as GuidanceAccessService);
    const plans = await service.plans();
    expect(plans.packages.map((p) => p.id)).toEqual(['basic', 'workspace']);
    expect(plans.packages.map((p) => p.requiresLabPolicyAcceptance)).toEqual([false, true]);
    expect(plans.labPolicy).toEqual(GUIDANCE_LAB_POLICY);
    expect(plans.packages[1]?.entitlements.map((e) => e.key)).toContain('labs.workspace_access');
  });
});
