import { describe, expect, it } from 'vitest';
import {
  GUIDANCE_LAB_POLICY,
  guidanceCheckoutSchema,
  hasGuidanceWorkspaceAccess,
  isEntitlementAvailable,
} from './package.schema.js';

const checkout = {
  packageId: '11111111-1111-4111-8111-111111111111',
  trackId: '22222222-2222-4222-8222-222222222222',
  checkoutKey: '33333333-3333-4333-8333-333333333333',
};

describe('R1 lab workspace contract', () => {
  it('does not confuse available workspaces with unavailable metered compute', () => {
    expect(isEntitlementAvailable('labs.workspace_access')).toBe(true);
    expect(isEntitlementAvailable('labs.post_access_days')).toBe(true);
    expect(isEntitlementAvailable('labs.credit_limit')).toBe(false);
    expect(isEntitlementAvailable('labs.concurrent_sessions')).toBe(false);
  });
  it('requires an explicit flag and rejects a corrupt snapshot', () => {
    expect(hasGuidanceWorkspaceAccess([{ key: 'labs.workspace_access', value: 1 }])).toBe(true);
    expect(hasGuidanceWorkspaceAccess([{ key: 'labs.workspace_access', value: 0 }])).toBe(false);
    expect(hasGuidanceWorkspaceAccess([{ key: 'labs.credit_limit', value: 600 }])).toBe(false);
    expect(hasGuidanceWorkspaceAccess({ key: 'labs.workspace_access', value: 1 })).toBe(false);
  });
  it('accepts the current policy version only; legacy non-lab offers remain valid', () => {
    expect(guidanceCheckoutSchema.safeParse(checkout).success).toBe(true);
    expect(guidanceCheckoutSchema.safeParse({ ...checkout, labPolicyVersion: GUIDANCE_LAB_POLICY.version }).success).toBe(true);
    expect(guidanceCheckoutSchema.safeParse({ ...checkout, labPolicyVersion: true }).success).toBe(false);
    expect(guidanceCheckoutSchema.safeParse({ ...checkout, labPolicyVersion: 'old-version' }).success).toBe(false);
  });
});
