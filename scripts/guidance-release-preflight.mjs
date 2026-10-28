// Read-only release inventory. With --database, read migration metadata in a
// read-only transaction; never changes settings, schema, grants or application data.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname.replace(/^\/(?:([A-Za-z]):)/, '$1:'));
const folder = resolve(root, 'apps/api/prisma/migrations');
const entries = (await readdir(folder, { withFileTypes: true })).filter(entry => entry.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));
const migrations = [];
for (const entry of entries) {
  const sql = await readFile(resolve(folder, entry.name, 'migration.sql'));
  migrations.push({ name: entry.name, sha256: createHash('sha256').update(sql).digest('hex') });
}
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const base = git('rev-parse', '--verify', `${process.env.GUIDANCE_RELEASE_BASE || 'f6fb0bd'}^{commit}`);
const baseNames = new Set(git('ls-tree', '-r', '--name-only', base, 'apps/api/prisma/migrations').split('\n')
  .filter(path => path.endsWith('/migration.sql')).map(path => path.split('/').at(-2)));
const report = { generatedAt: new Date().toISOString(), commit: git('rev-parse', 'HEAD'), base,
  version: JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8')).version,
  mode: process.argv.includes('--database') ? 'read-only database metadata' : 'local inventory only',
  migrations, newSinceBase: migrations.filter(row => !baseNames.has(row.name)), database: null };

if (process.argv.includes('--database')) {
  const url = process.env.MIGRATE_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim();
  assert.ok(url, 'Load MIGRATE_DATABASE_URL through the approved secret manager; never paste it into chat');
  const require = createRequire(resolve(root, 'apps/api/package.json'));
  const { Client } = require('pg');
  const { databaseConnection } = require(resolve(root, 'apps/api/dist/database/database-tls.js'));
  const client = new Client({ ...databaseConnection(url, process.env.DATABASE_CA_CERT), application_name: 'etra-guidance-release-preflight', statement_timeout: 15000 });
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const rows = (await client.query('SELECT migration_name,checksum,finished_at,rolled_back_at FROM _prisma_migrations ORDER BY migration_name')).rows;
    const applied = new Map(rows.filter(row => row.finished_at && !row.rolled_back_at).map(row => [row.migration_name, row]));
    const failed = rows.filter(row => !row.finished_at && !row.rolled_back_at).map(row => row.migration_name);
    const missing = migrations.filter(row => !applied.has(row.name)).map(row => row.name);
    const checksumMismatch = migrations.filter(row => applied.has(row.name) && applied.get(row.name).checksum !== row.sha256).map(row => row.name);
    const unknown = [...applied.keys()].filter(name => !migrations.some(row => row.name === name));
    report.database = { failed, pending: missing, checksumMismatch, unknown,
      decision: failed.length || checksumMismatch.length ? 'STOP: reconcile metadata without rewriting history' : missing.length ? 'PENDING: approved manual migration required before application deployment' : 'SCHEMA_METADATA_READY' };
    await client.query('ROLLBACK');
    if (failed.length || checksumMismatch.length) process.exitCode = 1;
  } finally { await client.end(); }
}
console.log(JSON.stringify(report, null, 2));
