import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, type TestContext } from 'vitest';
import { hasTestDatabase, resetTestSchema, TEST_DATABASE_URL } from './e2e-setup';

/**
 * The knowledge audit trail is append-only inside PostgreSQL, against the role the application really runs as.
 *
 * The application role is NOT a superuser and not the table owner, but the boot-time grant gives it
 * SELECT/INSERT/UPDATE/DELETE on every public table. So the trigger is the only thing standing between that role
 * and the audit history. The one change the trigger must still allow is the one the foreign key performs itself
 * (`ON DELETE SET NULL`) when an entry is deleted. A direct UPDATE that detaches an event from an entry that
 * still exists is tampering, and must be refused.
 *
 * What this does NOT claim: INSERT stays open, and the application role can still DELETE an entry, which detaches
 * its events and cascades its revisions. That is a separate privilege question, pinned down in the last case so it
 * cannot change unnoticed.
 *
 * Every run applies the real migration chain (`resetTestSchema`) and connects as a freshly created restricted role.
 *
 * 1.43.2: the function that 1.43.1 installed still named `knowledge_entries` without a schema and pinned no search_path, so a role that
 * could create temporary objects (the database-level TEMPORARY privilege is granted to PUBLIC by default) shadowed the parent table
 * with `CREATE TEMP TABLE knowledge_entries (id uuid)` and detached events from an entry that still existed. The cases tagged
 * "1.43.2" below pin that down, including a negative control that re-installs the 1.43.1 function to prove the technique works.
 */

const suite = hasTestDatabase ? describe : describe.skip;

const APPEND_ONLY = /append-only/;
const DENIED = /permission denied|must be owner/;

const MIGRATION_1431 = '20261021140000_knowledge_audit_trigger_harden';
const MIGRATION_1432 = '20261021180000_knowledge_audit_trigger_pin_search_path';
const migrationSql = (name: string): string =>
  readFileSync(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url), 'utf8');
// The CREATE OR REPLACE FUNCTION statement of a migration, taken from the file that really ships (comments removed first).
const functionSql = (name: string): string => {
  const code = migrationSql(name).split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n');
  const found = code.match(/CREATE OR REPLACE FUNCTION[\s\S]*?\n\$\$;/);
  if (!found) throw new Error(`no function statement in migration ${name}`);
  return found[0];
};

suite('knowledge_audit_events append-only trigger (restricted application role)', () => {
  let admin: Client;
  let app: Client;
  let role: string;
  let password: string;
  let canCreateRole = false;
  let seq = 0;

  const asRestricted = (): Client => {
    const url = new URL(TEST_DATABASE_URL!);
    url.username = role;
    url.password = password;
    return new Client({ connectionString: url.toString() });
  };

  // An entry with two events attached, written by the superuser connection so the setup never depends on the role under test.
  // The events carry a revision id so "nothing was altered" is checked against real values, not NULL = NULL.
  const seedEntry = async () => {
    seq += 1;
    const entry = await admin.query<{ id: string }>(
      `INSERT INTO knowledge_entries (id, key, locale, category, sensitivity, "updatedAt")
       VALUES (gen_random_uuid(), $1, 'ar', 'FAQ', 'PUBLIC_INFO', now()) RETURNING id`,
      [`audit_trigger_${seq}`],
    );
    const entryId = entry.rows[0]!.id;
    const events = await admin.query<{ id: string }>(
      `INSERT INTO knowledge_audit_events (id, "entryId", "revisionId", action, "actorId", detail) VALUES
         (gen_random_uuid(), $1, gen_random_uuid(), 'DRAFT_CREATED', gen_random_uuid(), '{"n":1}'),
         (gen_random_uuid(), $1, gen_random_uuid(), 'APPROVED', gen_random_uuid(), '{"n":2}') RETURNING id`,
      [entryId],
    );
    return { entryId, eventIds: events.rows.map((r) => r.id) };
  };
  const attachedTo = async (entryId: string) =>
    Number(
      (await admin.query<{ n: string }>('SELECT count(*) AS n FROM knowledge_audit_events WHERE "entryId" = $1', [entryId]))
        .rows[0]!.n,
    );
  const detachedAmong = async (ids: string[]) =>
    (await admin.query('SELECT 1 FROM knowledge_audit_events WHERE id = ANY($1) AND "entryId" IS NULL', [ids])).rowCount;
  const requireRole = (ctx: TestContext) => {
    if (canCreateRole) return;
    // In CI the database user is a superuser, so this must never be silently skipped there.
    if (process.env.REQUIRE_E2E_DATABASE === '1') throw new Error('cannot create a restricted role on the test database');
    ctx.skip();
  };

  beforeAll(async () => {
    resetTestSchema();
    admin = new Client({ connectionString: TEST_DATABASE_URL });
    await admin.connect();
    const me = await admin.query<{ ok: boolean }>('SELECT (rolsuper OR rolcreaterole) AS ok FROM pg_roles WHERE rolname = current_user');
    canCreateRole = me.rows[0]?.ok === true;
    if (!canCreateRole) return;

    role = `etra_kb_audit_${randomBytes(4).toString('hex')}`;
    password = randomBytes(12).toString('hex');
    const database = (await admin.query<{ d: string }>('SELECT current_database() AS d')).rows[0]!.d;
    // Mirrors the boot-time grant in bootstrap-db: DML on every table, no DDL, no TRUNCATE, no ownership.
    await admin.query(`CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${password}'`);
    await admin.query(`GRANT CONNECT ON DATABASE "${database}" TO ${role}`);
    await admin.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${role}`);
    app = asRestricted();
    await app.connect();
  }, 180_000);

  afterAll(async () => {
    await app?.end().catch(() => undefined);
    if (canCreateRole) {
      await admin.query(`DROP OWNED BY ${role}`).catch(() => undefined);
      await admin.query(`DROP ROLE IF EXISTS ${role}`).catch(() => undefined);
    }
    await admin?.end();
  });

  it('runs as a non-superuser that does not own the table (the premise of every case below)', async (ctx) => {
    requireRole(ctx);
    const who = await app.query<{ super: boolean; owner: boolean }>(
      `SELECT rolsuper AS super, (SELECT tableowner = current_user FROM pg_tables WHERE tablename = 'knowledge_audit_events') AS owner
         FROM pg_roles WHERE rolname = current_user`,
    );
    expect(who.rows[0]).toEqual({ super: false, owner: false });
  });

  it('refuses to detach an event from an entry that still exists: single row, and the whole entry', async (ctx) => {
    requireRole(ctx);
    const { entryId, eventIds } = await seedEntry();
    await expect(app.query('UPDATE knowledge_audit_events SET "entryId" = NULL WHERE id = $1', [eventIds[0]])).rejects.toThrow(APPEND_ONLY);
    await expect(app.query('UPDATE knowledge_audit_events SET "entryId" = NULL WHERE "entryId" = $1', [entryId])).rejects.toThrow(APPEND_ONLY);
    expect(await attachedTo(entryId)).toBe(2);
  });

  it('refuses the same detach from the table owner / superuser: the trigger fires for every role', async () => {
    const { entryId, eventIds } = await seedEntry();
    await expect(admin.query('UPDATE knowledge_audit_events SET "entryId" = NULL WHERE id = $1', [eventIds[0]])).rejects.toThrow(APPEND_ONLY);
    expect(await attachedTo(entryId)).toBe(2);
  });

  it('refuses every UPDATE that does not detach, including a no-op', async (ctx) => {
    requireRole(ctx);
    const { entryId, eventIds } = await seedEntry();
    const edits = [
      `action = 'REJECTED'`,
      `detail = '{"tampered":true}'`,
      `detail = detail`,
      `"actorId" = NULL`,
      `"revisionId" = NULL`,
      `"createdAt" = now() - interval '1 year'`,
      `id = gen_random_uuid()`,
    ];
    for (const edit of edits) {
      await expect(app.query(`UPDATE knowledge_audit_events SET ${edit} WHERE id = $1`, [eventIds[0]]), edit).rejects.toThrow(APPEND_ONLY);
    }
    expect(await attachedTo(entryId)).toBe(2);
  });

  it('refuses a detach that also edits any other column', async (ctx) => {
    requireRole(ctx);
    const { entryId, eventIds } = await seedEntry();
    const edits = [
      `action = 'REJECTED'`,
      `detail = '{"tampered":true}'`,
      `"actorId" = gen_random_uuid()`,
      `"revisionId" = gen_random_uuid()`,
      `"createdAt" = now() - interval '1 year'`,
    ];
    for (const edit of edits) {
      await expect(
        app.query(`UPDATE knowledge_audit_events SET "entryId" = NULL, ${edit} WHERE id = $1`, [eventIds[0]]),
        edit,
      ).rejects.toThrow(APPEND_ONLY);
    }
    expect(await attachedTo(entryId)).toBe(2);
  });

  it('refuses the single-statement trick that deletes the entry and detaches the events in one command', async (ctx) => {
    requireRole(ctx);
    const { entryId } = await seedEntry();
    await expect(
      app.query(
        `WITH gone AS (DELETE FROM knowledge_entries WHERE id = $1 RETURNING 1)
         UPDATE knowledge_audit_events SET "entryId" = NULL WHERE "entryId" = $1`,
        [entryId],
      ),
    ).rejects.toThrow(APPEND_ONLY);
    // The statement was rolled back as a whole: the entry and its trail are intact.
    expect((await admin.query('SELECT 1 FROM knowledge_entries WHERE id = $1', [entryId])).rowCount).toBe(1);
    expect(await attachedTo(entryId)).toBe(2);
  });

  it('refuses to re-attach a detached event to any entry', async (ctx) => {
    requireRole(ctx);
    const { entryId, eventIds } = await seedEntry();
    const other = await seedEntry();
    await app.query('DELETE FROM knowledge_entries WHERE id = $1', [entryId]); // legitimate: the events detach
    await expect(app.query('UPDATE knowledge_audit_events SET "entryId" = $1 WHERE id = $2', [other.entryId, eventIds[0]])).rejects.toThrow(APPEND_ONLY);
    expect(await attachedTo(other.entryId)).toBe(2);
    expect(await detachedAmong(eventIds)).toBe(2);
  });

  it('refuses DELETE of audit events (attached, detached, bulk) and TRUNCATE of the table', async (ctx) => {
    requireRole(ctx);
    const attached = await seedEntry();
    const gone = await seedEntry();
    await app.query('DELETE FROM knowledge_entries WHERE id = $1', [gone.entryId]);
    await expect(app.query('DELETE FROM knowledge_audit_events WHERE id = $1', [attached.eventIds[0]])).rejects.toThrow(APPEND_ONLY);
    await expect(app.query('DELETE FROM knowledge_audit_events WHERE id = $1', [gone.eventIds[0]])).rejects.toThrow(APPEND_ONLY);
    await expect(app.query('DELETE FROM knowledge_audit_events WHERE id = ANY($1)', [[...attached.eventIds, ...gone.eventIds]])).rejects.toThrow(APPEND_ONLY);
    await expect(app.query('TRUNCATE knowledge_audit_events')).rejects.toThrow(DENIED);
    expect((await admin.query('SELECT 1 FROM knowledge_audit_events WHERE id = ANY($1)', [[...attached.eventIds, ...gone.eventIds]])).rowCount).toBe(4);
  });

  it('cannot switch the trigger off, drop it, replace its function, or bypass it with replica mode', async (ctx) => {
    requireRole(ctx);
    await expect(app.query('ALTER TABLE knowledge_audit_events DISABLE TRIGGER knowledge_audit_events_append_only')).rejects.toThrow(DENIED);
    await expect(app.query('DROP TRIGGER knowledge_audit_events_append_only ON knowledge_audit_events')).rejects.toThrow(DENIED);
    await expect(
      app.query(`CREATE OR REPLACE FUNCTION knowledge_audit_events_append_only() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END'`),
    ).rejects.toThrow(DENIED);
    await expect(app.query('SET session_replication_role = replica')).rejects.toThrow(DENIED);
  });

  it('still lets the foreign key detach events when their entry is deleted: nothing is lost, nothing is altered', async (ctx) => {
    requireRole(ctx);
    const { entryId, eventIds } = await seedEntry();
    const before = (await admin.query('SELECT id, action, "actorId", "revisionId", detail, "createdAt" FROM knowledge_audit_events WHERE id = ANY($1) ORDER BY id', [eventIds])).rows;
    expect(before.every((r) => r.revisionId !== null && r.actorId !== null)).toBe(true);
    await app.query('DELETE FROM knowledge_entries WHERE id = $1', [entryId]);
    const after = (await admin.query('SELECT id, "entryId", action, "actorId", "revisionId", detail, "createdAt" FROM knowledge_audit_events WHERE id = ANY($1) ORDER BY id', [eventIds])).rows;
    expect(after.map((r) => r.entryId)).toEqual([null, null]);
    expect(after.map(({ entryId: _detached, ...rest }) => rest)).toEqual(before);
  });

  it('still detaches correctly for several entries deleted at once, and inside stricter isolation levels', async (ctx) => {
    requireRole(ctx);
    const a = await seedEntry();
    const b = await seedEntry();
    await app.query('DELETE FROM knowledge_entries WHERE id = ANY($1)', [[a.entryId, b.entryId]]);
    expect(await detachedAmong([...a.eventIds, ...b.eventIds])).toBe(4);

    for (const level of ['REPEATABLE READ', 'SERIALIZABLE']) {
      const c = await seedEntry();
      await app.query(`BEGIN ISOLATION LEVEL ${level}`);
      try {
        await app.query('DELETE FROM knowledge_entries WHERE id = $1', [c.entryId]);
        await app.query('COMMIT');
      } catch (error) {
        await app.query('ROLLBACK');
        throw error;
      }
      expect(await detachedAmong(c.eventIds), level).toBe(2);

      const d = await seedEntry();
      await app.query(`BEGIN ISOLATION LEVEL ${level}`);
      try {
        await expect(app.query('UPDATE knowledge_audit_events SET "entryId" = NULL WHERE "entryId" = $1', [d.entryId])).rejects.toThrow(APPEND_ONLY);
      } finally {
        // Always leave the shared connection outside a transaction, even when the assertion above fails.
        await app.query('ROLLBACK');
      }
      expect(await attachedTo(d.entryId), level).toBe(2);
    }
  });

  it('still lets the application append events, including ones that name no entry', async (ctx) => {
    requireRole(ctx);
    const { entryId } = await seedEntry();
    await app.query(`INSERT INTO knowledge_audit_events (id, "entryId", action, detail) VALUES (gen_random_uuid(), $1, 'PUBLISHED', '{}')`, [entryId]);
    await app.query(`INSERT INTO knowledge_audit_events (id, action, detail) VALUES (gen_random_uuid(), 'SYNC_SKIPPED', '{"unattached":true}')`);
    expect(await attachedTo(entryId)).toBe(3);
  });

  it('documents the residual privilege: the application role can still delete an entry, which detaches its events and cascades its revisions', async (ctx) => {
    requireRole(ctx);
    const { entryId, eventIds } = await seedEntry();
    await admin.query(
      `INSERT INTO knowledge_revisions (id, "entryId", version, title, body, "sourceKind", "contentHash")
       VALUES (gen_random_uuid(), $1, 1, 't', 'b', 'MANUAL', 'h')`,
      [entryId],
    );
    await app.query('DELETE FROM knowledge_entries WHERE id = $1', [entryId]);
    expect((await admin.query('SELECT 1 FROM knowledge_revisions WHERE "entryId" = $1', [entryId])).rowCount).toBe(0);
    expect(await detachedAmong(eventIds)).toBe(2);
    // If a later change revokes DELETE on knowledge_entries from the application role, this case should be rewritten, not deleted.
  });

  // ------------------------------------------------------------------ 1.43.2: search_path / temporary-schema shadowing
  // A fresh session as the restricted role. Its temporary objects die with the session, so they can never leak into other cases
  // (they would otherwise shadow `knowledge_entries` for the shared `app` connection).
  const inRoleSession = async <T>(fn: (session: Client) => Promise<T>): Promise<T> => {
    const session = asRestricted();
    await session.connect();
    try {
      return await fn(session);
    } finally {
      await session.end().catch(() => undefined);
    }
  };
  // Qualified on purpose: under a hostile search_path the statement must still reach the REAL audit table.
  const detachEntry = 'UPDATE public.knowledge_audit_events SET "entryId" = NULL WHERE "entryId" = $1';

  it('1.43.2 premise: the application role can create temporary objects, but nothing in public', async (ctx) => {
    requireRole(ctx);
    const r = await app.query<{ temp: boolean; create_public: boolean }>(
      `SELECT has_database_privilege(current_user, current_database(), 'TEMPORARY') AS temp,
              has_schema_privilege(current_user, 'public', 'CREATE') AS create_public`,
    );
    expect(r.rows[0]).toEqual({ temp: true, create_public: false });
  });

  it('1.43.2 negative control: against the 1.43.1 function a temporary-table shadow DOES defeat the check (so the refusals below mean something)', async (ctx) => {
    requireRole(ctx);
    const { entryId, eventIds } = await seedEntry();
    await admin.query(functionSql(MIGRATION_1431));
    try {
      await inRoleSession(async (session) => {
        await expect(session.query(detachEntry, [entryId])).rejects.toThrow(APPEND_ONLY); // refused while nothing is shadowed
        await session.query('CREATE TEMP TABLE knowledge_entries (id uuid)');
        const detached = await session.query(detachEntry, [entryId]);
        expect(detached.rowCount).toBe(2); // accepted although the real parent entry still exists
      });
      expect((await admin.query('SELECT 1 FROM public.knowledge_entries WHERE id = $1', [entryId])).rowCount).toBe(1);
      expect(await detachedAmong(eventIds)).toBe(2);
    } finally {
      await admin.query(functionSql(MIGRATION_1432)); // always leave the shipped function installed
    }
  });

  it('1.43.2 refuses the temporary-table shadow: the identical exploit is rejected, for one event and for the whole entry', async (ctx) => {
    requireRole(ctx);
    const { entryId, eventIds } = await seedEntry();
    await inRoleSession(async (session) => {
      await session.query('CREATE TEMP TABLE knowledge_entries (id uuid)');
      await expect(session.query('UPDATE knowledge_audit_events SET "entryId" = NULL WHERE id = $1', [eventIds[0]])).rejects.toThrow(APPEND_ONLY);
      await expect(session.query(detachEntry, [entryId])).rejects.toThrow(APPEND_ONLY);
    });
    expect(await attachedTo(entryId)).toBe(2);
  });

  it('1.43.2: changing the session search_path (temporary first, an own schema first, SET LOCAL) cannot restore the bypass', async (ctx) => {
    requireRole(ctx);
    const { entryId } = await seedEntry();
    const schema = `kb_shadow_${randomBytes(4).toString('hex')}`;
    await admin.query(`CREATE SCHEMA ${schema} AUTHORIZATION ${role}`); // a schema the restricted role owns, so it can put tables in it
    try {
      await inRoleSession(async (session) => {
        await session.query('CREATE TEMP TABLE knowledge_entries (id uuid)');
        await session.query(`CREATE TABLE ${schema}.knowledge_entries (id uuid)`);
        for (const path of ['pg_temp, public', 'pg_temp', `${schema}, public`, `${schema}, pg_temp, public`, 'public, pg_temp']) {
          await session.query(`SET search_path = ${path}`);
          await expect(session.query(detachEntry, [entryId]), `search_path = ${path}`).rejects.toThrow(APPEND_ONLY);
        }
        await session.query('BEGIN');
        try {
          await session.query(`SET LOCAL search_path = ${schema}, pg_temp`);
          await expect(session.query(detachEntry, [entryId])).rejects.toThrow(APPEND_ONLY);
        } finally {
          await session.query('ROLLBACK');
        }
      });
    } finally {
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    }
    expect(await attachedTo(entryId)).toBe(2);
  });

  it('1.43.2: the installed function is the pinned, schema-qualified one, and the same trigger is still bound to it', async () => {
    const fn = await admin.query<{ prosecdef: boolean; proconfig: string[] | null; prosrc: string; owner_matches: boolean; trigger_count: string; trigger_uses_it: boolean; trigger_enabled: string }>(
      `SELECT p.prosecdef, p.proconfig, p.prosrc, (p.proowner = c.relowner) AS owner_matches,
              (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal) AS trigger_count,
              EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal AND t.tgfoid = p.oid) AS trigger_uses_it,
              (SELECT t.tgenabled FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal) AS trigger_enabled
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         CROSS JOIN pg_class c
        WHERE n.nspname = 'public' AND p.proname = 'knowledge_audit_events_append_only' AND p.pronargs = 0
          AND c.oid = 'public.knowledge_audit_events'::regclass`,
    );
    const row = fn.rows[0]!;
    expect(row.prosecdef).toBe(false);
    expect(row.proconfig).toEqual(['search_path=pg_catalog, pg_temp']); // pg_catalog first, the temporary schema LAST
    expect(row.prosrc).toContain('public."knowledge_entries"');
    expect(row.prosrc).not.toMatch(/FROM\s+"knowledge_entries"/); // no remaining unqualified reference to the parent table
    expect(row.owner_matches).toBe(true);
    expect(Number(row.trigger_count)).toBe(1);
    expect(row.trigger_uses_it).toBe(true);
    expect(row.trigger_enabled).toBe('O');
  });

  it('1.43.2: legitimate parent deletion still detaches the events while the session carries a shadow table and a hostile search_path', async (ctx) => {
    requireRole(ctx);
    const { entryId, eventIds } = await seedEntry();
    await inRoleSession(async (session) => {
      await session.query('CREATE TEMP TABLE knowledge_entries (id uuid)');
      await session.query('SET search_path = pg_temp, public');
      await session.query('DELETE FROM public.knowledge_entries WHERE id = $1', [entryId]);
    });
    expect(await detachedAmong(eventIds)).toBe(2); // nothing lost: the foreign key's own detach is unaffected by the session's settings
  });

  it('1.43.2 migration on a database that already holds data: only the function changes (no rewrite, same trigger, same rows), and it is idempotent', async () => {
    const { entryId } = await seedEntry();
    await admin.query(
      `INSERT INTO knowledge_revisions (id, "entryId", version, title, body, "sourceKind", "contentHash")
       VALUES (gen_random_uuid(), $1, 1, 't', 'b', 'MANUAL', 'h')`,
      [entryId],
    );
    const fingerprint = async () =>
      (
        await admin.query(
          `SELECT (SELECT md5(COALESCE(string_agg(e::text, ',' ORDER BY e.id), '')) FROM knowledge_entries e)     AS entries,
                  (SELECT md5(COALESCE(string_agg(r::text, ',' ORDER BY r.id), '')) FROM knowledge_revisions r)  AS revisions,
                  (SELECT md5(COALESCE(string_agg(v::text, ',' ORDER BY v.id), '')) FROM knowledge_audit_events v) AS events,
                  (SELECT string_agg(c.relname || ':' || c.relfilenode::text, ',' ORDER BY c.relname) FROM pg_class c
                    WHERE c.oid IN ('public.knowledge_entries'::regclass, 'public.knowledge_revisions'::regclass, 'public.knowledge_audit_events'::regclass)) AS files,
                  (SELECT t.oid::text || ':' || t.tgenabled::text FROM pg_trigger t
                    WHERE t.tgrelid = 'public.knowledge_audit_events'::regclass AND NOT t.tgisinternal) AS trigger`,
        )
      ).rows[0];
    await admin.query(functionSql(MIGRATION_1431)); // the state a database is in after 1.43.1
    try {
      const before = await fingerprint();
      await admin.query(migrationSql(MIGRATION_1432));
      const after = await fingerprint();
      expect(after).toEqual(before); // identical rows, identical files on disk (no table rewrite), identical trigger oid and state
      await admin.query(migrationSql(MIGRATION_1432));
      expect(await fingerprint()).toEqual(after); // running it again changes nothing
    } finally {
      await admin.query(migrationSql(MIGRATION_1432)); // always leave the shipped function installed
    }
  });
});
