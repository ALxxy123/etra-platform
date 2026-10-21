-- Follow-up to 20261021100000_knowledge_base: close a gap in the append-only audit trigger.
--
-- The first version let through any UPDATE that only set "entryId" to NULL, so the restricted application role
-- (which holds UPDATE on every public table after the boot-time grant) could detach audit events from an entry that
-- still exists, hiding them from entry-scoped audit queries without deleting anything.
--
-- The only change that must stay allowed is the one the foreign key performs itself (ON DELETE SET NULL) when an
-- entry is deleted. That referential action runs only after the entry row is gone, and the foreign key is not
-- deferrable, so a non-null "entryId" always names an existing entry except inside that action. Requiring the parent
-- to be absent therefore rejects every direct detach while leaving entry deletion untouched.
--
-- Metadata-only: CREATE OR REPLACE keeps the existing trigger bound to the function. No table is rewritten and no
-- row is read or changed. The earlier migration is deliberately left as it was merged.
CREATE OR REPLACE FUNCTION "knowledge_audit_events_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD."entryId" IS NOT NULL AND NEW."entryId" IS NULL
     AND NEW."id" = OLD."id"
     AND NEW."revisionId" IS NOT DISTINCT FROM OLD."revisionId"
     AND NEW."action" = OLD."action"
     AND NEW."actorId" IS NOT DISTINCT FROM OLD."actorId"
     AND NEW."detail" = OLD."detail"
     AND NEW."createdAt" = OLD."createdAt"
     AND NOT EXISTS (SELECT 1 FROM "knowledge_entries" WHERE "id" = OLD."entryId") THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'knowledge_audit_events is append-only (% refused)', TG_OP USING ERRCODE = '42501';
END;
$$;
