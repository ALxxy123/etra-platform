-- Follow-up to 20261021140000_knowledge_audit_trigger_harden: close a bypass of the append-only audit trigger.
--
-- Finding: that version rejected a direct detach (entryId -> NULL) only while "knowledge_entries" still contained the parent, but it
-- named the table without a schema and pinned no search_path. Names inside a function are resolved through the CALLER's search_path,
-- and a session's temporary schema is searched first for tables. The application role keeps the database-level TEMPORARY privilege
-- (PostgreSQL grants it to PUBLIC by default), so it could run
--     CREATE TEMP TABLE knowledge_entries (id uuid);
-- and the "parent is gone" test then read that empty temporary table: a direct UPDATE detaching an event from an entry that STILL
-- EXISTS was accepted. Reproduced on a disposable PostgreSQL with the real bootstrap-db grants.
--
-- Fix, two independent measures:
--   1. the parent table is schema-qualified (public."knowledge_entries"), so the lookup cannot be redirected by any search_path;
--   2. the function carries its own search_path = pg_catalog, pg_temp: built-ins and operators resolve in pg_catalog first, and the
--      temporary schema is listed LAST (it is otherwise searched first).
-- The function stays SECURITY INVOKER (no privilege change) and keeps its name, owner, privileges and trigger binding.
--
-- Metadata-only: CREATE OR REPLACE FUNCTION replaces the function body and its settings in place. The trigger is bound by OID and
-- is untouched; no table is rewritten, and no row is read, inserted, updated or deleted. The earlier migrations are left as merged.
--
-- Assumes the knowledge tables live in the "public" schema, as every environment of this project uses. If they did not, the function
-- would raise an error and refuse (fail closed) instead of silently allowing a detach.
CREATE OR REPLACE FUNCTION public."knowledge_audit_events_append_only"() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD."entryId" IS NOT NULL AND NEW."entryId" IS NULL
     AND NEW."id" = OLD."id"
     AND NEW."revisionId" IS NOT DISTINCT FROM OLD."revisionId"
     AND NEW."action" = OLD."action"
     AND NEW."actorId" IS NOT DISTINCT FROM OLD."actorId"
     AND NEW."detail" = OLD."detail"
     AND NEW."createdAt" = OLD."createdAt"
     AND NOT EXISTS (SELECT 1 FROM public."knowledge_entries" WHERE "id" = OLD."entryId") THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'knowledge_audit_events is append-only (% refused)', TG_OP USING ERRCODE = '42501';
END;
$$;
