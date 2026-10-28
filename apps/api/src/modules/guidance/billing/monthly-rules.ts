/**
 * Proposed monthly billing rule, pending product sign-off: a calendar month in UTC,
 * at the same clock time, retaining the original day as the billing anchor. Short
 * months clamp that day; the next calculation must receive the original anchor.
 * This is an implementation proposal, not a previously approved owner decision.
 */
export function addBillingMonth(start: Date, anchorDay = start.getUTCDate()): Date {
  if (!Number.isFinite(start.getTime()) || !Number.isInteger(anchorDay) || anchorDay < 1 || anchorDay > 31) {
    throw new RangeError('A valid billing date and anchor day (1–31) are required');
  }
  const next = new Date(start.getTime());
  // Move from day one so January 31 cannot overflow directly into March.
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const last = new Date(next.getTime());
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  next.setUTCDate(Math.min(anchorDay, last.getUTCDate()));
  return next;
}

export const GUIDANCE_CONTENT_GRACE_MS = 3 * 24 * 60 * 60 * 1000;
export const GUIDANCE_INITIAL_REFUND_MS = 3 * 24 * 60 * 60 * 1000;

/** Account capabilities/mandate handling have not been verified for guidance. */
export const GUIDANCE_AUTOMATIC_RENEWAL_AVAILABLE = false;

export interface MonthlyTermAccessInput {
  startsAt: Date | null;
  endsAt: Date | null;
  status: string;
  revokedAt?: Date | null;
}

export interface MonthlyTermAccess {
  state: 'ACTIVE' | 'GRACE' | 'LOCKED' | 'FROZEN';
  services: boolean;
  content: boolean;
}

const access = (state: MonthlyTermAccess['state']): MonthlyTermAccess => ({
  state,
  services: state === 'ACTIVE',
  content: state === 'ACTIVE' || state === 'GRACE',
});

/** Paid service uses [start,end); grace uses [end,end+72h), with no new services. */
export function monthlyAccess(term: MonthlyTermAccessInput, now = new Date()): MonthlyTermAccess {
  // Security withdrawal/refund never creates a content grace period.
  if (term.revokedAt || ['CANCELLED', 'CANCELED', 'REFUNDED', 'REVOKED'].includes(term.status)) return access('LOCKED');
  if (term.status === 'FROZEN' || term.status === 'PAUSED') return access('FROZEN');
  const start = term.startsAt?.getTime();
  const end = term.endsAt?.getTime();
  const time = now.getTime();
  if (start === undefined || end === undefined || !Number.isFinite(start) || !Number.isFinite(end)
      || !Number.isFinite(time) || end <= start || time < start) return access('LOCKED');
  if (term.status !== 'ACTIVE' && term.status !== 'EXPIRED') return access('LOCKED');
  if (time < end) return term.status === 'ACTIVE' ? access('ACTIVE') : access('LOCKED');
  return access(time < end + GUIDANCE_CONTENT_GRACE_MS ? 'GRACE' : 'LOCKED');
}

export type InitialRefundEligibility =
  | { eligible: true; reason: 'ELIGIBLE' }
  | { eligible: false; reason: 'RENEWAL_POLICY_UNAPPROVED' | 'NOT_STARTED' | 'OUTSIDE_WINDOW' | 'PAID_SESSION_USED' };

/**
 * paidSessionUsed must come from paid-session completion, not reservations or the
 * independent free introduction. Callers must read it under the settlement lock.
 * Renewal refund policy is deliberately unconfigured; do not inherit this rule.
 */
export function initialRefundEligibility(
  input: { purpose: 'INITIAL' | 'PURCHASE' | 'RENEWAL'; startsAt: Date | null; paidSessionUsed: boolean; paidAt?: Date | null },
  now = new Date(),
): InitialRefundEligibility {
  if (input.purpose === 'RENEWAL') return { eligible: false, reason: 'RENEWAL_POLICY_UNAPPROVED' };
  const start = input.startsAt?.getTime();
  const time = now.getTime();
  if (start === undefined || !Number.isFinite(start) || !Number.isFinite(time) || time < start
      || input.paidAt === null || (input.paidAt !== undefined && (!Number.isFinite(input.paidAt.getTime()) || input.paidAt > now))) {
    return { eligible: false, reason: 'NOT_STARTED' };
  }
  if (time >= start + GUIDANCE_INITIAL_REFUND_MS) return { eligible: false, reason: 'OUTSIDE_WINDOW' };
  if (input.paidSessionUsed) return { eligible: false, reason: 'PAID_SESSION_USED' };
  return { eligible: true, reason: 'ELIGIBLE' };
}
