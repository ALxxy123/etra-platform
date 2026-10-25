BEGIN;
DELETE FROM refresh_tokens WHERE "expiresAt" < now() - interval '7 days' OR "revokedAt" < now() - interval '7 days';
ROLLBACK;
