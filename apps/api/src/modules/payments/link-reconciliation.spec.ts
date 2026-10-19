import { describe, expect, it } from 'vitest';
import {
  LINK_CHECK_MAX_DELAY_MS,
  classifyProviderFailure,
  confirmedLinkClosure,
  nextLinkCheckAt,
} from './link-reconciliation';
import {
  GatewayRequestRejectedError,
  GatewayUnavailableError,
} from './providers/gateway-errors';
import type { PaymentLinkState } from './providers/payment-provider.interface';

describe('provider-confirmed closure', () => {
  const now = new Date('2026-10-19T00:00:00Z');
  const past = new Date(now.getTime() - 60_000);
  const future = new Date(now.getTime() + 60_000);
  it('accepts an elapsed COMPLETED link only with explicit zero collection', () => {
    expect(confirmedLinkClosure({ status: 'COMPLETED', validUntil: past, amountCollected: 0 }, now)).toEqual(past);
  });
  it.each([
    ['COMPLETED', past, 1], ['COMPLETED', past, null],
    ['COMPLETED', null, 0], ['COMPLETED', future, 0],
    ['COMPLETED', new Date('invalid'), 0], ['UNKNOWN', past, 0],
    ['ACTIVE', future, 0], ['INACTIVE', null, 1],
  ] as const)('does not infer closure from %s/%s/%s', (status, validUntil, amountCollected) => {
    expect(confirmedLinkClosure({ status, validUntil, amountCollected } as PaymentLinkState, now)).toBeNull();
  });
  it('preserves INACTIVE and elapsed ACTIVE proof; collection is checked separately before release', () => {
    expect(confirmedLinkClosure({ status: 'INACTIVE', validUntil: null, amountCollected: null }, now)).toEqual(now);
    expect(confirmedLinkClosure({ status: 'ACTIVE', validUntil: past, amountCollected: 0 }, now)).toEqual(past);
  });
});

describe('provider failure classification (B3)', () => {
  it.each([
    [401, 'auth'],
    [403, 'auth'],
    [404, 'not_found'],
    [429, 'retryable'],
    [400, 'rejected'],
    [409, 'rejected'],
    [422, 'rejected'],
  ] as const)('HTTP %i → %s', (status, kind) => {
    expect(classifyProviderFailure(new GatewayRequestRejectedError('x', status))).toBe(kind);
  });

  it('408 / 5xx / network / unparseable bodies are retryable', () => {
    expect(classifyProviderFailure(new GatewayUnavailableError('x', 503))).toBe('retryable');
    expect(classifyProviderFailure(new GatewayUnavailableError('x', 408))).toBe('retryable');
    expect(classifyProviderFailure(new TypeError('fetch failed'))).toBe('retryable');
    expect(classifyProviderFailure(new SyntaxError('Unexpected token <'))).toBe('retryable');
  });

  it('a 4xx without a known status is a rejection, never "no money collected"', () => {
    expect(classifyProviderFailure(new GatewayRequestRejectedError('x'))).toBe('rejected');
  });
});

describe('retry schedule (B3)', () => {
  const now = new Date('2026-10-18T00:00:00Z');
  const delay = (attempts: number) => nextLinkCheckAt(now, attempts).getTime() - now.getTime();

  it('backs off exponentially from 5 minutes and caps at 6 hours', () => {
    expect(delay(1)).toBe(5 * 60_000);
    expect(delay(2)).toBe(10 * 60_000);
    expect(delay(3)).toBe(20 * 60_000);
    expect(delay(8)).toBe(LINK_CHECK_MAX_DELAY_MS);
    expect(delay(500)).toBe(LINK_CHECK_MAX_DELAY_MS);
  });
});
