#!/usr/bin/env node
// Runs before migration/bootstrap commands, which execute before Nest validates
// its runtime environment. Keep this dependency-free so Prisma can use it too.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @param {Record<string, string | undefined>} env */
export function assertPreviewDatabaseIsolation(env) {
  if (env.GUIDANCE_PREVIEW?.trim() !== 'true') return;
  if (env.NODE_ENV?.trim() === 'production') {
    throw new Error('GUIDANCE_PREVIEW is not allowed when NODE_ENV=production');
  }
  const allowedHosts = new Set([
    'localhost', '127.0.0.1', '::1', '[::1]',
    ...(env.GUIDANCE_PREVIEW_DB_HOSTS ?? '').split(',')
      .map((host) => host.trim().toLowerCase()).filter(Boolean),
  ]);
  for (const key of [
    'DATABASE_URL', 'MIGRATE_DATABASE_URL', 'LEGACY_DATABASE_URL', 'SHADOW_DATABASE_URL',
  ]) {
    const value = env[key]?.trim();
    if (!value && key !== 'DATABASE_URL') continue;
    let url;
    try {
      url = new URL(value ?? '');
    } catch {
      throw new Error(`${key} must be a valid PostgreSQL URL in guidance preview`);
    }
    // pg/libpq can use query parameters instead of URL.hostname. Reject these
    // alternate destinations rather than validating a host the driver ignores.
    if (url.searchParams.has('host') || url.searchParams.has('hostaddr')) {
      throw new Error(`${key} must not override the database host in query parameters in guidance preview`);
    }
    if (!['postgresql:', 'postgres:'].includes(url.protocol) ||
        !allowedHosts.has(url.hostname.toLowerCase())) {
      // Report the variable, never its credential-bearing value.
      throw new Error(`${key} host must be local or listed in GUIDANCE_PREVIEW_DB_HOSTS`);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    assertPreviewDatabaseIsolation(process.env);
  } catch (error) {
    console.error(`[startup preflight] ${error.message}`);
    process.exitCode = 1;
  }
}
