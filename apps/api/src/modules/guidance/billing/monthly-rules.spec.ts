import { describe, expect, it } from 'vitest';
import { addBillingMonth, GUIDANCE_AUTOMATIC_RENEWAL_AVAILABLE, initialRefundEligibility, monthlyAccess } from './monthly-rules';

describe('monthly calendar billing proposal', () => {
  it.each([
    ['2027-01-31T14:22:33.456Z', '2027-02-28T14:22:33.456Z'],
    ['2028-01-31T14:22:33.456Z', '2028-02-29T14:22:33.456Z'],
    ['2028-02-29T23:59:59.999Z', '2028-03-29T23:59:59.999Z'],
    ['2026-12-31T00:00:00.000Z', '2027-01-31T00:00:00.000Z'],
    ['2026-04-30T09:00:00.000Z', '2026-05-30T09:00:00.000Z'],
  ])('calendar month %s -> %s without changing input', (source, expected) => {
    const start = new Date(source);
    expect(addBillingMonth(start).toISOString()).toBe(expected);
    expect(start.toISOString()).toBe(source);
  });

  it('retains the original 31st anchor after a short month', () => {
    const february = addBillingMonth(new Date('2027-01-31T10:00:00Z'), 31);
    expect(addBillingMonth(february, 31).toISOString()).toBe('2027-03-31T10:00:00.000Z');
  });

  it.each([0, 32, 1.5, NaN])('rejects invalid anchor %s', (anchor) => {
    expect(() => addBillingMonth(new Date('2026-01-01T00:00:00Z'), anchor)).toThrow(RangeError);
  });

  it('rejects an invalid date', () => {
    expect(() => addBillingMonth(new Date(NaN), 1)).toThrow(RangeError);
  });

  it('never claims automatic renewal is available without verified provider capability', () => {
    expect(GUIDANCE_AUTOMATIC_RENEWAL_AVAILABLE).toBe(false);
  });
});

const startsAt = new Date('2026-10-27T12:00:00Z');
const endsAt = new Date('2026-11-27T12:00:00Z');
const term = { startsAt, endsAt, status: 'ACTIVE' };

describe('monthly service and 72-hour content access', () => {
  it.each([
    ['2026-10-27T11:59:59.999Z', 'LOCKED', false, false],
    ['2026-10-27T12:00:00.000Z', 'ACTIVE', true, true],
    ['2026-11-27T11:59:59.999Z', 'ACTIVE', true, true],
    ['2026-11-27T12:00:00.000Z', 'GRACE', false, true],
    ['2026-11-30T11:59:59.999Z', 'GRACE', false, true],
    ['2026-11-30T12:00:00.000Z', 'LOCKED', false, false],
  ])('%s has state %s', (time, state, services, content) => {
    expect(monthlyAccess(term, new Date(time))).toEqual({ state, services, content });
  });

  it('does not need scheduler expiry to stop services', () => {
    expect(monthlyAccess(term, endsAt).services).toBe(false);
    expect(monthlyAccess({ ...term, status: 'EXPIRED' }, endsAt).state).toBe('GRACE');
  });

  it.each(['CANCELLED', 'CANCELED', 'REFUNDED', 'REVOKED'])('%s has no grace', (status) => {
    expect(monthlyAccess({ ...term, status }, endsAt)).toEqual({ state: 'LOCKED', services: false, content: false });
  });

  it('revocation overrides an active term and its grace', () => {
    expect(monthlyAccess({ ...term, revokedAt: startsAt }, startsAt).state).toBe('LOCKED');
    expect(monthlyAccess({ ...term, revokedAt: startsAt }, endsAt).state).toBe('LOCKED');
  });

  it.each(['FROZEN', 'PAUSED'])('%s suspends both services and content', (status) => {
    expect(monthlyAccess({ ...term, status }, startsAt)).toEqual({ state: 'FROZEN', services: false, content: false });
  });

  it.each([
    { ...term, startsAt: null }, { ...term, endsAt: null }, { ...term, endsAt: startsAt },
    { ...term, endsAt: new Date(NaN) }, { ...term, status: 'PENDING' },
  ])('incomplete or contradictory term stays locked', (input) => {
    expect(monthlyAccess(input, startsAt).state).toBe('LOCKED');
  });
});

describe('initial purchase refund eligibility', () => {
  const purchase = { purpose: 'PURCHASE' as const, startsAt, paidSessionUsed: false, paidAt: startsAt };

  it('is available from paid service start even when payment was earlier', () => {
    expect(initialRefundEligibility({ ...purchase, paidAt: new Date('2026-10-01T00:00:00Z') }, startsAt))
      .toEqual({ eligible: true, reason: 'ELIGIBLE' });
  });

  it('does not treat free introduction or a reservation as paidSessionUsed', () => {
    expect(initialRefundEligibility(purchase, startsAt).eligible).toBe(true);
    expect(initialRefundEligibility({ ...purchase, paidSessionUsed: true }, startsAt))
      .toEqual({ eligible: false, reason: 'PAID_SESSION_USED' });
  });

  it('uses an exact 72-hour boundary', () => {
    expect(initialRefundEligibility(purchase, new Date('2026-10-30T11:59:59.999Z')).eligible).toBe(true);
    expect(initialRefundEligibility(purchase, new Date('2026-10-30T12:00:00Z')))
      .toEqual({ eligible: false, reason: 'OUTSIDE_WINDOW' });
  });

  it('does not apply the initial refund rule to renewal payments', () => {
    expect(initialRefundEligibility({ ...purchase, purpose: 'RENEWAL' }, startsAt))
      .toEqual({ eligible: false, reason: 'RENEWAL_POLICY_UNAPPROVED' });
  });

  it.each([
    { ...purchase, startsAt: null }, { ...purchase, startsAt: new Date(NaN) },
    { ...purchase, paidAt: null }, { ...purchase, paidAt: new Date('2027-01-01T00:00:00Z') },
    { ...purchase, startsAt: new Date('2027-01-01T00:00:00Z') },
  ])('does not invent service activation/payment', (input) => {
    expect(initialRefundEligibility(input, startsAt)).toEqual({ eligible: false, reason: 'NOT_STARTED' });
  });
});
