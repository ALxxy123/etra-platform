#!/usr/bin/env node
// What application startup may do to the database schema.
//
//   MIGRATIONS_ON_START=verify (default)  never migrate; refuse to start while a
//                                          migration in the image is unapplied or failed
//   MIGRATIONS_ON_START=deploy            legacy behaviour: `prisma migrate deploy`
//
// Migrations are a release decision (the manual "Migrate production database"
// workflow), not a side effect of a container booting. Fail closed: a database we
// cannot read is treated like one that is behind.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const apiRoot = resolve(here, '..');

/**
 * @param {string[]} expected migration folder names shipped with this build
 * @param {{ migration_name: string, finished_at: Date | null, rolled_back_at: Date | null }[]} rows
 */
export function migrationGaps(expected, rows) {
  const applied = new Set(rows.filter((row) => row.finished_at && !row.rolled_back_at).map((row) => row.migration_name));
  const failed = rows.filter((row) => !row.finished_at && !row.rolled_back_at).map((row) => row.migration_name);
  const known = new Set(expected);
  return {
    pending: expected.filter((name) => !applied.has(name)),
    failed,
    // Applied in the database but absent from this build: the image is older than the schema.
    unknown: [...applied].filter((name) => !known.has(name)),
  };
}

/** @param {string} dir */
export function shippedMigrations(dir) {
  return readdirSync(dir, { withFileTypes: true })
    // Same rule as Prisma: every folder holding a migration.sql (including the 0_init baseline).
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, 'migration.sql')))
    .map((entry) => entry.name)
    .sort();
}

/** @param {Record<string, string | undefined>} env */
export function startupMode(env) {
  const mode = (env.MIGRATIONS_ON_START ?? '').trim() || 'verify';
  if (mode !== 'verify' && mode !== 'deploy') throw new Error(`MIGRATIONS_ON_START must be verify or deploy, got "${mode}"`);
  return mode;
}

async function verify(env) {
  const url = env.MIGRATE_DATABASE_URL?.trim() || env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const require = createRequire(resolve(apiRoot, 'package.json'));
  const { Client } = require('pg');
  // Same TLS handling as the application when the compiled helper is present.
  let connection = { connectionString: url };
  try {
    const tls = require(resolve(apiRoot, 'dist/database/database-tls.js'));
    connection = tls.databaseConnection(url, env.DATABASE_CA_CERT);
  } catch { /* source checkout without a build: plain connection string */ }
  const client = new Client({ ...connection, application_name: 'etra-startup-migrations' });
  await client.connect();
  try {
    const { rows } = await client.query('SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations');
    return migrationGaps(shippedMigrations(resolve(apiRoot, 'prisma/migrations')), rows);
  } finally {
    await client.end();
  }
}

async function main() {
  const mode = startupMode(process.env);
  if (mode === 'deploy') {
    console.warn('[startup-migrations] MIGRATIONS_ON_START=deploy: applying migrations at startup (explicit opt-in)');
    const result = spawnSync('pnpm', ['--filter', '@etra/api', 'db:deploy'], { stdio: 'inherit', shell: process.platform === 'win32' });
    process.exit(result.status ?? 1);
  }
  let gaps;
  try {
    gaps = await verify(process.env);
  } catch (error) {
    // Report the failure class, never a connection string.
    console.error(`[startup-migrations] cannot verify the migration state: ${error instanceof Error ? error.message.split('\n')[0] : 'unknown error'}`);
    console.error('[startup-migrations] refusing to start. Grant SELECT on _prisma_migrations to the runtime role, or fix connectivity.');
    process.exit(1);
  }
  if (gaps.failed.length || gaps.pending.length) {
    if (gaps.failed.length) console.error(`[startup-migrations] failed migrations: ${gaps.failed.join(', ')}`);
    if (gaps.pending.length) console.error(`[startup-migrations] unapplied migrations: ${gaps.pending.join(', ')}`);
    console.error('[startup-migrations] refusing to start. Apply them through the approved "Migrate production database" workflow first.');
    process.exit(1);
  }
  if (gaps.unknown.length) console.warn(`[startup-migrations] database has migrations this build does not ship: ${gaps.unknown.join(', ')} (older image on a newer schema)`);
  console.log('[startup-migrations] schema up to date; no migration was run');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`[startup-migrations] ${error instanceof Error ? error.message : 'failed'}`);
    process.exit(1);
  });
}
