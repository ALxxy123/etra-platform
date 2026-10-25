import { describe, expect, it } from 'vitest';
import { poolLimits, TRANSACTION_DEFAULTS } from './pool-config';

describe('poolLimits', () => {
  it('uses bounded defaults when nothing is configured', () => {
    expect(poolLimits({})).toEqual({ max: 10, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 30_000 });
  });

  it('reads overrides and treats blank values (how deploy panels "unset") as defaults', () => {
    expect(poolLimits({ DB_POOL_MAX: '25', DB_POOL_CONNECT_TIMEOUT_MS: '  ', DB_POOL_IDLE_TIMEOUT_MS: '5000' })).toEqual({
      max: 25,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 5000,
    });
  });

  it.each(['0', '-1', '1.5', 'abc'])('rejects DB_POOL_MAX=%s instead of silently falling back', (value) => {
    expect(() => poolLimits({ DB_POOL_MAX: value })).toThrow(/DB_POOL_MAX/);
  });

  it('gives lock-holding transactions more room than Prisma defaults (2 s wait / 5 s run)', () => {
    expect(TRANSACTION_DEFAULTS.maxWait).toBeGreaterThan(2000);
    expect(TRANSACTION_DEFAULTS.timeout).toBeGreaterThan(5000);
  });
});
