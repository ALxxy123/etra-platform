import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LOCAL_DB_HOSTS } from '../src/config/guidance-preview';
import { assertPreviewDatabaseIsolation } from './check-startup-env.mjs';

const isolated = {
  GUIDANCE_PREVIEW: 'true',
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://localhost:55432/etra_preview',
};

describe('database preflight before startup mutations', () => {
  it('preserves ordinary production startup when preview is off', () => {
    expect(() => assertPreviewDatabaseIsolation({
      NODE_ENV: 'production', DATABASE_URL: 'postgresql://live.invalid/etra',
    })).not.toThrow();
  });

  it('rejects preview in production before any database command', () => {
    expect(() => assertPreviewDatabaseIsolation({ ...isolated, NODE_ENV: 'production' }))
      .toThrow(/NODE_ENV=production/);
  });

  it.each(['DATABASE_URL', 'MIGRATE_DATABASE_URL', 'LEGACY_DATABASE_URL', 'SHADOW_DATABASE_URL'])(
    'rejects an unapproved %s even when the runtime DB is local', (key) => {
      expect(() => assertPreviewDatabaseIsolation({
        ...isolated, [key]: 'postgresql://live.invalid/etra',
      })).toThrow(new RegExp(`${key} host`));
    },
  );

  it.each(['not a url', 'https://localhost/etra', 'postgresql:///etra'])(
    'rejects malformed or hostless database URLs (%s)', (url) => {
      expect(() => assertPreviewDatabaseIsolation({ ...isolated, MIGRATE_DATABASE_URL: url }))
        .toThrow(/MIGRATE_DATABASE_URL/);
    },
  );

  it('uses the runtime local host policy, including IPv6', () => {
    for (const host of LOCAL_DB_HOSTS) {
      const hostname = host === '::1' ? '[::1]' : host;
      expect(() => assertPreviewDatabaseIsolation({
        ...isolated, DATABASE_URL: `postgresql://${hostname}/preview`,
      })).not.toThrow();
    }
  });

  it.each(['host=live.invalid', 'hostaddr=203.0.113.10'])(
    'rejects query parameters that can bypass the URL host check (%s)', (query) => {
      expect(() => assertPreviewDatabaseIsolation({
        ...isolated, MIGRATE_DATABASE_URL: `${isolated.DATABASE_URL}?${query}`,
      })).toThrow(/MIGRATE_DATABASE_URL.*override/);
    },
  );

  it('accepts explicitly approved test hosts and empty optional URLs', () => {
    expect(() => assertPreviewDatabaseIsolation({
      ...isolated,
      GUIDANCE_PREVIEW_DB_HOSTS: ' Preview-DB.internal, db ',
      MIGRATE_DATABASE_URL: 'postgresql://preview-db.internal/preview',
      LEGACY_DATABASE_URL: '  ', SHADOW_DATABASE_URL: '',
    })).not.toThrow();
  });

  it('CLI fails without leaking credentials or connecting to the database', () => {
    const testUrl = new URL('postgresql://live.invalid/etra');
    testUrl.username = 'owner';
    testUrl.password = randomUUID();
    const result = spawnSync(process.execPath, [
      fileURLToPath(new URL('./check-startup-env.mjs', import.meta.url)),
    ], {
      encoding: 'utf8',
      env: { ...process.env, ...isolated, MIGRATE_DATABASE_URL: testUrl.href },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('MIGRATE_DATABASE_URL');
    expect(result.stderr).not.toContain(testUrl.password);
  });
});
