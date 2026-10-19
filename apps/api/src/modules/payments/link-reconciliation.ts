import {
  GatewayRequestRejectedError,
  GatewayUnavailableError,
} from './providers/gateway-errors';
import type { PaymentLinkState } from './providers/payment-provider.interface';

/**
 * COMPLETED is also returned for a naturally expired, unpaid StreamPay link.
 * It proves closure only with an elapsed provider expiry and explicit zero
 * collection. Missing/future expiry or unknown collection never qualify.
 */
export function confirmedLinkClosure(state: PaymentLinkState, now: Date): Date | null {
  if ((state.amountCollected ?? 0) > 0) return null;
  if (state.status === 'INACTIVE') return now;
  const expiry = state.validUntil;
  if (!expiry || !Number.isFinite(expiry.getTime()) || expiry.getTime() > now.getTime()) return null;
  if (state.status === 'ACTIVE' || (state.status === 'COMPLETED' && state.amountCollected === 0)) return expiry;
  return null;
}

/**
 * How a provider failure affects one payment link's reconciliation.
 *
 * - `auth` (401/403): the integration itself is broken — not this link.
 *   The whole run stops; nothing is recorded against individual payments.
 * - `not_found` (404): the provider has no such link (deleted, wrong id).
 *   That is NOT evidence that no money was collected: manual reconciliation.
 * - `rejected` (other 4xx): a request the provider will keep refusing.
 * - `retryable` (408, 429, 5xx, network, unparseable body): try again later.
 */
export type ProviderFailure = 'auth' | 'not_found' | 'rejected' | 'retryable';

export function classifyProviderFailure(error: unknown): ProviderFailure {
  if (error instanceof GatewayRequestRejectedError) {
    if (error.status === 401 || error.status === 403) return 'auth';
    if (error.status === 404) return 'not_found';
    if (error.status === 429) return 'retryable';
    return 'rejected';
  }
  if (error instanceof GatewayUnavailableError) return 'retryable';
  return 'retryable';
}

/** First retry after 5 minutes, doubling, capped at 6 hours. */
export const LINK_CHECK_BASE_DELAY_MS = 5 * 60_000;
export const LINK_CHECK_MAX_DELAY_MS = 6 * 3_600_000;
/**
 * Unresolved attempts before a single escalation to admins (≈ 1.5 days with
 * the schedule above). Automatic attempts stop at this bound; an operator
 * must investigate and explicitly requeue it. An unverifiable state is never
 * released or falsely classified as a closed/active link.
 */
export const LINK_CHECK_ESCALATE_AFTER = 12;

export function nextLinkCheckAt(now: Date, attempts: number): Date {
  const exponent = Math.max(0, Math.min(attempts - 1, 20));
  const delay = Math.min(LINK_CHECK_BASE_DELAY_MS * 2 ** exponent, LINK_CHECK_MAX_DELAY_MS);
  return new Date(now.getTime() + delay);
}

/** Raised to stop a run when the provider rejects our credentials. */
export class ProviderAuthIncident extends Error {
  constructor(readonly providerError: unknown) {
    super('payment provider rejected authentication (401/403)');
    this.name = 'ProviderAuthIncident';
  }
}
