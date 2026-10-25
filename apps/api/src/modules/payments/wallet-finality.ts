import type { LinkPaymentObservation, PaymentLinkState } from './providers/payment-provider.interface';

/**
 * Evidence-based finality for the external leg of a mixed wallet order.
 *
 * StreamPay documents that deactivating a link does not stop payments already in progress,
 * and publishes no maximum settlement time. Nothing here may therefore conclude "this link
 * will never be paid". The best this can say is RELEASE_CANDIDATE: closed, nothing collected,
 * every attempt in a status we *assume* terminal, and quiet for longer than StreamPay's
 * documented webhook retry horizon. A candidate is a prompt for human review, not a release.
 */

/** StreamPay retries a webhook 5 times after 5, 30, 120, 360 and 720 minutes (docs/webhooks). */
export const WEBHOOK_RETRY_HORIZON_MS = (5 + 30 + 120 + 360 + 720) * 60_000;
/** Quiet window: the retry horizon plus margin. A policy margin, not a provider guarantee. */
export const FINALITY_QUIET_MS = 24 * 60 * 60_000;

const COLLECTED = new Set(['SUCCEEDED', 'SETTLED']);
const REFUNDED = new Set(['REFUNDED', 'PARTIALLY_REFUNDED']);
/** Documented PaymentStatusEnum values that mean "may still move". */
const IN_FLIGHT = new Set(['PENDING', 'PROCESSING', 'UNDER_REVIEW']);
/** Assumed terminal failures. StreamPay does not document terminality — UNVERIFIED. */
const FAILED = new Set(['FAILED', 'CANCELED', 'EXPIRED', 'FAILED_INITIATION']);

export type FinalityState =
  | 'COLLECTED' | 'REFUNDED' | 'IN_FLIGHT' | 'OPEN' | 'UNKNOWN' | 'QUIET' | 'RELEASE_CANDIDATE';

export interface FinalityAssessment {
  state: FinalityState;
  reason: string;
  /** When closure was first established; persisted so the quiet window is not reset. */
  closedAt: string | null;
  quietUntil: string | null;
}

export interface FinalityInput {
  link: PaymentLinkState;
  payments: LinkPaymentObservation[];
  expectedMinor: bigint;
  now: Date;
  /** Our own confirmed deactivation, or the first time we observed the link closed. */
  firstClosedAt?: Date | null;
}

export function assessFinality(input: FinalityInput): FinalityAssessment {
  const { link, payments, expectedMinor, now } = input;
  const verdict = (state: FinalityState, reason: string, closedAt: Date | null = null): FinalityAssessment => ({
    state, reason, closedAt: closedAt?.toISOString() ?? null,
    quietUntil: closedAt ? new Date(closedAt.getTime() + FINALITY_QUIET_MS).toISOString() : null,
  });

  // Money first: any collected or refunded attempt decides the order, whatever the link says.
  const collected = payments.filter(payment => COLLECTED.has(payment.status));
  if (collected.length) {
    const total = collected.reduce<bigint | null>((sum, payment) =>
      sum === null || payment.amountMinor === null ? null : sum + payment.amountMinor, 0n);
    return total === expectedMinor
      ? verdict('COLLECTED', 'provider reports a collected payment for the full external amount')
      : verdict('UNKNOWN', 'collected amount differs from the external amount or is not exact');
  }
  if (payments.some(payment => REFUNDED.has(payment.status)))
    return verdict('REFUNDED', 'provider reports a refunded payment on this link');
  if (payments.some(payment => IN_FLIGHT.has(payment.status)))
    return verdict('IN_FLIGHT', 'a payment attempt is still pending, processing or under review');
  const unknown = payments.find(payment => !FAILED.has(payment.status));
  if (unknown) return verdict('UNKNOWN', `unrecognized payment status ${unknown.status.slice(0, 40)}`);

  // Collection must be explicitly zero; a missing figure is not zero.
  if (link.amountCollected === null || link.amountCollected === undefined)
    return verdict('UNKNOWN', 'link collection amount unavailable');
  if (link.amountCollected !== 0)
    return verdict('UNKNOWN', 'link reports collection without a matching payment');

  const expired = link.validUntil !== null && link.validUntil !== undefined && link.validUntil.getTime() <= now.getTime();
  let closedAt: Date | null = null;
  if (link.status === 'INACTIVE') closedAt = input.firstClosedAt ?? now;
  // Observed in production (1.40.2): a naturally expired link reads COMPLETED with zero collection.
  else if ((link.status === 'COMPLETED' || link.status === 'ACTIVE') && expired) closedAt = link.validUntil!;
  else if (link.status === 'ACTIVE') return verdict('OPEN', 'link still accepts payments');
  else return verdict('UNKNOWN', `link status ${link.status} without elapsed expiry`);

  // Keep the earliest closure we ever established.
  if (input.firstClosedAt && input.firstClosedAt < closedAt) closedAt = input.firstClosedAt;
  if (now.getTime() - closedAt.getTime() < FINALITY_QUIET_MS)
    return verdict('QUIET', 'closed with nothing collected; inside the quiet window', closedAt);
  return verdict('RELEASE_CANDIDATE', 'closed, zero collected, only assumed-terminal failures, quiet window elapsed', closedAt);
}
