import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrationGaps, shippedMigrations, startupMode } from './startup-migrations.mjs';

const done = (name: string) => ({ migration_name: name, finished_at: new Date(), rolled_back_at: null });

describe('startup migration guard', () => {
  it('defaults to verify; deploy is an explicit opt-in; anything else is refused', () => {
    expect(startupMode({})).toBe('verify');
    expect(startupMode({ MIGRATIONS_ON_START: ' ' })).toBe('verify');
    expect(startupMode({ MIGRATIONS_ON_START: 'deploy' })).toBe('deploy');
    expect(() => startupMode({ MIGRATIONS_ON_START: 'yes' })).toThrow('verify or deploy');
  });

  it('reports pending, failed and unknown migrations', () => {
    const gaps = migrationGaps(['20260101000000_a', '20260102000000_b', '20260103000000_c'], [
      done('20260101000000_a'),
      { migration_name: '20260102000000_b', finished_at: null, rolled_back_at: null },
      done('20251231000000_z'),
    ]);
    expect(gaps).toEqual({ pending: ['20260102000000_b', '20260103000000_c'], failed: ['20260102000000_b'], unknown: ['20251231000000_z'] });
  });

  it('a rolled-back attempt is not applied', () => {
    expect(migrationGaps(['20260101000000_a'], [{ migration_name: '20260101000000_a', finished_at: new Date(), rolled_back_at: new Date() }]).pending)
      .toEqual(['20260101000000_a']);
  });

  it('reads the real migrations folder in order, including the wallet migrations', () => {
    const names = shippedMigrations(resolve(process.cwd(), 'apps/api/prisma/migrations'));
    expect(names).toEqual([...names].sort());
    expect(names[0]).toBe('0_init');
    expect(names).toContain('20261025000000_student_wallet');
    expect(names).toContain('20261026000000_wallet_reviews');
  });

  it('neither startup path runs prisma migrate deploy unless explicitly opted in', () => {
    const rootStart = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')).scripts.start as string;
    const docker = readFileSync(resolve(process.cwd(), 'apps/api/Dockerfile'), 'utf8');
    for (const command of [rootStart, docker]) {
      expect(command).toContain('apps/api/scripts/startup-migrations.mjs');
      expect(command).not.toContain('db:deploy');
    }
  });
});
