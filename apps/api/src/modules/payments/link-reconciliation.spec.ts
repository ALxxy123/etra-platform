import { describe, expect, it } from 'vitest';
import {
  LINK_CHECK_MAX_DELAY_MS,
  classifyProviderFailure,
  nextLinkCheckAt,
} from './link-reconciliation';
import {
  GatewayRequestRejectedError,
  GatewayUnavailableError,
} from './providers/gateway-errors';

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
