-- ROLLBACK for 20261029000000_wallet_grants — valid only while student_wallet_grants* hold no financial effect
-- (no recipient with journalId). Run as the owner, inside one transaction.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '3s';
-- Let any existing grant transaction finish before testing its financial effect,
-- and prevent new executions from racing the check and the DROP.
LOCK TABLE public.student_wallet_grants, public.student_wallet_grant_recipients IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM student_wallet_grant_recipients WHERE "journalId" IS NOT NULL) THEN
    RAISE EXCEPTION 'grants already produced journals: roll forward, do not drop';
  END IF;
END $$;
DROP TABLE student_wallet_grant_recipients;
DROP TABLE student_wallet_grants;
DROP FUNCTION sw_grant_recipient_guard();
DROP FUNCTION sw_grant_guard();
DROP INDEX IF EXISTS "student_wallet_audit_action_createdAt_idx";
DELETE FROM _prisma_migrations WHERE migration_name = '20261029000000_wallet_grants';
COMMIT;
