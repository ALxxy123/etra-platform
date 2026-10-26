import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyTestEnv, hasTestDatabase, resetTestSchema } from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;
const script = resolve(process.cwd(), 'apps/api/scripts/startup-migrations.mjs');
const LATEST = '20261026000000_wallet_reviews';

/** The guard that replaced `prisma migrate deploy` at startup, against a real database. */
describeE2E('startup migration guard (database)', () => {
  let client: Client;
  const run = (env: Record<string, string | undefined>) => spawnSync(process.execPath, [script], {
    env: { ...process.env, MIGRATE_DATABASE_URL: '', ...env }, encoding: 'utf8', timeout: 60_000,
  });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await client.connect();
  }, 180_000);

  afterAll(async () => {
    await client?.query(`UPDATE _prisma_migrations SET rolled_back_at = NULL WHERE migration_name = $1`, [LATEST]).catch(() => undefined);
    await client?.end();
  });

  it('starts on an up-to-date schema without running any migration', () => {
    const result = run({ DATABASE_URL: process.env.TEST_DATABASE_URL });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('no migration was run');
  });

  it('refuses to start while a shipped migration is unapplied, naming it', async () => {
    await client.query(`UPDATE _prisma_migrations SET rolled_back_at = now() WHERE migration_name = $1`, [LATEST]);
    const result = run({ DATABASE_URL: process.env.TEST_DATABASE_URL });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(LATEST);
    expect(result.stderr).toContain('refusing to start');
    await client.query(`UPDATE _prisma_migrations SET rolled_back_at = NULL WHERE migration_name = $1`, [LATEST]);
  });

  it('fails closed when the migration table cannot be read, without leaking the URL', () => {
    const url = new URL(process.env.TEST_DATABASE_URL!);
    url.pathname = '/database_that_does_not_exist';
    const result = run({ DATABASE_URL: url.toString() });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('cannot verify the migration state');
    expect(result.stderr).not.toContain(url.password || 'never-present');
  });

  it('rejects an unknown mode instead of guessing', () => {
    const result = run({ DATABASE_URL: process.env.TEST_DATABASE_URL, MIGRATIONS_ON_START: 'auto' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('verify or deploy');
  });
});
