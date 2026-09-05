import { readFileSync } from 'node:fs';
import { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import { hasTestDatabase, TEST_DATABASE_URL } from './e2e-setup';

const suite = hasTestDatabase ? describe : describe.skip;

suite('Grant ownership migration', () => {
  it('executes the migration and preserves purchases made after a grant', async () => {
    const client = new Client({ connectionString: TEST_DATABASE_URL });
    await client.connect();
    try {
      // Temporary tables shadow application tables for this connection only.
      await client.query(`
        CREATE TEMP TABLE enrollments (id uuid, status text, "deletedAt" timestamp);
        CREATE TEMP TABLE access_grants (id uuid, "enrollmentId" uuid, "studentId" uuid,
          "courseId" uuid, "revokedAt" timestamp, "createdAt" timestamp);
        CREATE TEMP TABLE payments ("userId" uuid, "courseId" uuid, status text, "paidAt" timestamp);
        INSERT INTO enrollments VALUES
          ('00000000-0000-4000-8000-000000000001', 'ACTIVE', NULL),
          ('00000000-0000-4000-8000-000000000002', 'ACTIVE', NULL);
        INSERT INTO access_grants VALUES
          ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001',
           '00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000031', NULL, '2026-09-01'),
          ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000002',
           '00000000-0000-4000-8000-000000000022', '00000000-0000-4000-8000-000000000031', NULL, '2026-09-01');
        INSERT INTO payments VALUES ('00000000-0000-4000-8000-000000000022',
          '00000000-0000-4000-8000-000000000031', 'PAID', '2026-09-02');
      `);
      const sql = readFileSync(new URL('../prisma/migrations/20260906010000_grant_access_ownership/migration.sql', import.meta.url), 'utf8');
      await client.query(sql);
      const result = await client.query('SELECT "activeGrantId" FROM enrollments ORDER BY id');
      expect(result.rows).toEqual([
        { activeGrantId: '00000000-0000-4000-8000-000000000011' },
        { activeGrantId: null },
      ]);
    } finally {
      await client.end();
    }
  });
});
