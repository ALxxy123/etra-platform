import { describe, expect, it } from 'vitest';
import { FINALITY_QUIET_MS, WEBHOOK_RETRY_HORIZON_MS, assessFinality, type FinalityInput } from './wallet-finality';
import { exactMinor } from './providers/streampay.provider';

const now = new Date('2026-10-25T12:00:00Z');
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
const base = (over: Partial<FinalityInput> = {}): FinalityInput => ({
  link: { status: 'INACTIVE', validUntil: hoursAgo(30), amountCollected: 0 },
  payments: [], expectedMinor: 10_000n, now, firstClosedAt: hoursAgo(30), ...over,
});

describe('assessFinality', () => {
  it('keeps the quiet window longer than StreamPay webhook retries', () => {
    expect(WEBHOOK_RETRY_HORIZON_MS).toBe(1235 * 60_000);
    expect(FINALITY_QUIET_MS).toBeGreaterThan(WEBHOOK_RETRY_HORIZON_MS);
  });

  it('a collected full amount decides the order even on a deactivated link', () => {
    expect(assessFinality(base({ payments: [{ id: 'p', status: 'SUCCEEDED', amountMinor: 10_000n }] })).state).toBe('COLLECTED');
    expect(assessFinality(base({ payments: [{ id: 'p', status: 'SETTLED', amountMinor: 10_000n }] })).state).toBe('COLLECTED');
  });

  it('a collected amount that differs or is inexact is never treated as collected or failed', () => {
    expect(assessFinality(base({ payments: [{ id: 'p', status: 'SUCCEEDED', amountMinor: 9_999n }] })).state).toBe('UNKNOWN');
    expect(assessFinality(base({ payments: [{ id: 'p', status: 'SUCCEEDED', amountMinor: null }] })).state).toBe('UNKNOWN');
  });

  it('in-flight attempts block release however old the closure is', () => {
    for (const status of ['PENDING', 'PROCESSING', 'UNDER_REVIEW'])
      expect(assessFinality(base({ payments: [{ id: 'f', status: 'FAILED', amountMinor: 10_000n }, { id: 'p', status, amountMinor: 10_000n }] })).state).toBe('IN_FLIGHT');
  });

  it('refunded attempts are reported, and unknown statuses are never assumed terminal', () => {
    expect(assessFinality(base({ payments: [{ id: 'p', status: 'PARTIALLY_REFUNDED', amountMinor: 10_000n }] })).state).toBe('REFUNDED');
    expect(assessFinality(base({ payments: [{ id: 'p', status: 'ON_HOLD_NEW', amountMinor: 10_000n }] })).state).toBe('UNKNOWN');
  });

  it('missing or positive collection without a payment is unknown, not zero', () => {
    expect(assessFinality(base({ link: { status: 'INACTIVE', validUntil: null, amountCollected: null } })).state).toBe('UNKNOWN');
    expect(assessFinality(base({ link: { status: 'INACTIVE', validUntil: null, amountCollected: 100 } })).state).toBe('UNKNOWN');
  });

  it('an active unexpired link is open; an unknown link status is unknown', () => {
    expect(assessFinality(base({ link: { status: 'ACTIVE', validUntil: new Date(now.getTime() + 60_000), amountCollected: 0 } })).state).toBe('OPEN');
    expect(assessFinality(base({ link: { status: 'UNKNOWN', validUntil: null, amountCollected: 0 } })).state).toBe('UNKNOWN');
    expect(assessFinality(base({ link: { status: 'COMPLETED', validUntil: null, amountCollected: 0 } })).state).toBe('UNKNOWN');
  });

  it('a closed link with only failed attempts stays QUIET for 24h, then becomes only a candidate', () => {
    const recent = assessFinality(base({ firstClosedAt: hoursAgo(20), payments: [{ id: 'f', status: 'FAILED', amountMinor: 10_000n }] }));
    expect(recent).toMatchObject({ state: 'QUIET', closedAt: hoursAgo(20).toISOString(), quietUntil: hoursAgo(-4).toISOString() });
    expect(assessFinality(base({ payments: [{ id: 'f', status: 'CANCELED', amountMinor: 10_000n }] })).state).toBe('RELEASE_CANDIDATE');
  });

  it('a naturally expired COMPLETED link with zero collection counts as closed at its expiry', () => {
    const result = assessFinality(base({ link: { status: 'COMPLETED', validUntil: hoursAgo(25), amountCollected: 0 }, firstClosedAt: null }));
    expect(result).toMatchObject({ state: 'RELEASE_CANDIDATE', closedAt: hoursAgo(25).toISOString() });
  });

  it('first observation of an unexpected INACTIVE starts the quiet window now, never in the past', () => {
    expect(assessFinality(base({ link: { status: 'INACTIVE', validUntil: null, amountCollected: 0 }, firstClosedAt: null })))
      .toMatchObject({ state: 'QUIET', closedAt: now.toISOString() });
  });
});

describe('exactMinor', () => {
  it('parses provider decimals exactly and rejects anything lossy', () => {
    expect(exactMinor('100')).toBe(10_000n);
    expect(exactMinor('100.5')).toBe(10_050n);
    expect(exactMinor('100.0000')).toBe(10_000n);
    expect(exactMinor(85.25)).toBe(8_525n);
    expect(exactMinor('100.005')).toBeNull();
    expect(exactMinor('-1')).toBeNull();
    expect(exactMinor('1e3')).toBeNull();
    expect(exactMinor(null)).toBeNull();
  });
});
