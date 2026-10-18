-- 1.40.0 — checkout lifecycle (F-01/P-01) and manual-payment value audit (F-04).
-- Additive only: every new column is nullable or has a default, so existing
-- rows and the running 1.39.x code are unaffected until the new code deploys.

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "checkoutKey" TEXT,
ADD COLUMN     "checkoutUrl" TEXT,
ADD COLUMN     "checkoutExpiresAt" TIMESTAMP(3),
ADD COLUMN     "checkoutSupersededAt" TIMESTAMP(3),
ADD COLUMN     "linkDeactivatedAt" TIMESTAMP(3),
ADD COLUMN     "linkDeactivationError" TEXT,
ADD COLUMN     "checkoutClosedAt" TIMESTAMP(3),
ADD COLUMN     "linkCheckAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "linkCheckNextAt" TIMESTAMP(3),
ADD COLUMN     "linkCheckLastError" TEXT,
ADD COLUMN     "linkCheckEscalatedAt" TIMESTAMP(3);

-- At most one OPEN checkout per buyer and course. Legacy rows keep NULL, and
-- PostgreSQL treats NULLs as distinct, so the index builds on existing data.
-- CreateIndex
CREATE UNIQUE INDEX "payments_checkoutKey_key" ON "payments"("checkoutKey");

-- CreateIndex
CREATE INDEX "payments_status_checkoutClosedAt_idx" ON "payments"("status", "checkoutClosedAt");

-- AlterTable
ALTER TABLE "manual_payment_audits" ADD COLUMN     "expectedAmount" DECIMAL(10,2),
ADD COLUMN     "underpayment" BOOLEAN NOT NULL DEFAULT false;

-- Append-only audit of every link-lifecycle decision (dry-run and live).
-- CreateTable
CREATE TABLE "payment_link_audits" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "providerLinkId" TEXT,
    "mode" TEXT NOT NULL,
    "phase" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "providerStatus" TEXT,
    "amountCollected" DECIMAL(10,2),
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_link_audits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_link_audits_paymentId_createdAt_idx" ON "payment_link_audits"("paymentId", "createdAt");

-- CreateIndex
CREATE INDEX "payment_link_audits_outcome_createdAt_idx" ON "payment_link_audits"("outcome", "createdAt");

-- AddForeignKey
ALTER TABLE "payment_link_audits" ADD CONSTRAINT "payment_link_audits_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
