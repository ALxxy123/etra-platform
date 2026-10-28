import { describe, expect, it } from 'vitest';
import { initialGuidanceRefundEligibility, remainingFreezeMilliseconds, resumedFreezeEnd } from './subscription-action-rules';

const start = new Date('2026-01-31T09:00:00Z');
const base = { purpose: 'PURCHASE', paidAt: start, serviceStartsAt: start, usedPaidSessions: 0, accessOrigin: 'PURCHASE', requestedAt: start };

describe('Guidance initial refund policy', () => {
  it('allows an unused initial paid term before the exact three-day boundary', () => {
    expect(initialGuidanceRefundEligibility({ ...base, requestedAt: new Date(start.getTime() + 3 * 86_400_000 - 1) })).toEqual({ eligible: true });
  });
  it('ends the window exactly at 72 hours', () => {
    expect(initialGuidanceRefundEligibility({ ...base, requestedAt: new Date(start.getTime() + 3 * 86_400_000) }).eligible).toBe(false);
  });
  it('starts the clock at service activation, not an earlier payment while waiting for a mentor', () => {
    expect(initialGuidanceRefundEligibility({ ...base, paidAt: new Date('2025-12-01T09:00:00Z') })).toEqual({ eligible: true });
    expect(initialGuidanceRefundEligibility({ ...base, serviceStartsAt: null })).toEqual({ eligible: true });
  });
  it.each(['RENEWAL', 'UPGRADE', 'REPURCHASE'])('does not invent a policy for %s', (purpose) => {
    expect(initialGuidanceRefundEligibility({ ...base, purpose }).eligible).toBe(false);
  });
  it('excludes grants and unpaid requests', () => {
    expect(initialGuidanceRefundEligibility({ ...base, accessOrigin: 'INTERNAL_GRANT' }).eligible).toBe(false);
    expect(initialGuidanceRefundEligibility({ ...base, paidAt: null }).eligible).toBe(false);
  });
  it('rejects use of a paid session; intro sessions are never counted by this policy', () => {
    expect(initialGuidanceRefundEligibility({ ...base, usedPaidSessions: 1 }).eligible).toBe(false);
    expect(initialGuidanceRefundEligibility(base).eligible).toBe(true);
  });
});

describe('Freeze preserves exact unused service time', () => {
  it('adds the unused milliseconds once to the actual resume date', () => {
    const remaining = remainingFreezeMilliseconds(new Date(start.getTime() + 1234567), start);
    expect(remaining).toBe(1234567n);
    expect(resumedFreezeEnd(remaining, new Date('2026-02-27T23:59:59Z'))?.toISOString()).toBe('2026-02-28T00:20:33.567Z');
  });
  it('keeps not-started subscriptions not started and clamps exhausted time to zero', () => {
    expect(remainingFreezeMilliseconds(null, start)).toBeNull();
    expect(resumedFreezeEnd(null, start)).toBeNull();
    expect(remainingFreezeMilliseconds(new Date(start.getTime() - 1), start)).toBe(0n);
  });
  it('rejects invalid persisted duration', () => {
    expect(() => resumedFreezeEnd(-1n, start)).toThrow();
  });
});
