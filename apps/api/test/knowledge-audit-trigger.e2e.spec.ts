import { randomBytes } from 'node:crypto';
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
 */

const suite = hasTestDatabase ? describe : describe.skip;

const APPEND_ONLY = /append-only/;
const DENIED = /permission denied|must be owner/;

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
});
