-- ROLLBACK for 20261027000000_wallet_grants — valid only while student_wallet_grants* hold no financial effect
-- (no recipient with journalId). Run as the owner, inside one transaction.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM student_wallet_grant_recipients WHERE "journalId" IS NOT NULL) THEN
    RAISE EXCEPTION 'grants already produced journals: roll forward, do not drop';
  END IF;
END $$;
DROP TABLE student_wallet_grant_recipients;
DROP TABLE student_wallet_grants;
DROP FUNCTION sw_grant_recipient_guard();
DROP FUNCTION sw_grant_guard();
DELETE FROM _prisma_migrations WHERE migration_name = '20261027000000_wallet_grants';
COMMIT;
