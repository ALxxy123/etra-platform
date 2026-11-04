-- Live classroom 1.61.0: per-session delivery (external link or built-in ETRA classroom).
-- Constant default: metadata-only on PostgreSQL 11+, no table rewrite. Existing rows stay EXTERNAL.
ALTER TABLE "live_sessions" ADD COLUMN     "delivery" VARCHAR(16) NOT NULL DEFAULT 'EXTERNAL';
