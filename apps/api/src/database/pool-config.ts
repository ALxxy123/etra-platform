/**
 * Explicit connection-pool limits for the ORM pool. `pg` defaults are `max: 10` and no
 * connection timeout, so a saturated pool made requests (and /health) wait forever.
 * Environment-driven so the limits follow the real `max_connections` without a rebuild:
 * (instances x DB_POOL_MAX) + lock pools + job clients must stay below it.
 */
export type PoolLimits = {
  max: number;
  connectionTimeoutMillis: number;
  idleTimeoutMillis: number;
};

function positiveInt(raw: string | undefined, fallback: number, name: string): number {
  const value = raw?.trim();
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} must be a positive integer, got "${value}"`);
  }
  return parsed;
}

export function poolLimits(env: Record<string, string | undefined> = process.env): PoolLimits {
  return {
    max: positiveInt(env.DB_POOL_MAX, 10, 'DB_POOL_MAX'),
    connectionTimeoutMillis: positiveInt(env.DB_POOL_CONNECT_TIMEOUT_MS, 10_000, 'DB_POOL_CONNECT_TIMEOUT_MS'),
    idleTimeoutMillis: positiveInt(env.DB_POOL_IDLE_TIMEOUT_MS, 30_000, 'DB_POOL_IDLE_TIMEOUT_MS'),
  };
}

/**
 * Defaults for interactive transactions. Prisma's own (maxWait 2 s, timeout 5 s) count the wait for an
 * advisory/row lock against the budget, so a burst on one hot key failed with P2028 instead of queueing
 * (measured: 32 of 60 concurrent requests). Callers that pass their own options keep them.
 */
export const TRANSACTION_DEFAULTS = { maxWait: 10_000, timeout: 20_000 } as const;
