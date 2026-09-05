ALTER TABLE "payments"
  ADD COLUMN "settlementPending" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "settlementRetryAt" TIMESTAMP(3),
  ADD COLUMN "receiptSentAt" TIMESTAMP(3);
CREATE INDEX "payments_settlement_pending_retry_idx"
  ON "payments" ("settlementRetryAt") WHERE "settlementPending" = true;
ALTER TABLE "notifications" ADD COLUMN "dedupeKey" TEXT;
CREATE UNIQUE INDEX "notifications_dedupeKey_key" ON "notifications" ("dedupeKey");

ALTER TABLE "payments" ADD COLUMN "accessGrantedAt" TIMESTAMP(3), ADD COLUMN "accessRevokedAt" TIMESTAMP(3);
