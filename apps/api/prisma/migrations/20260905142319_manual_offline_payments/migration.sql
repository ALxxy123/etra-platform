-- AlterEnum
ALTER TYPE "PaymentProvider" ADD VALUE 'OFFLINE';

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "offlineReference" TEXT,
ADD COLUMN     "offlineTransferredAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "manual_payment_audits" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "actorId" UUID,
    "reference" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "transferredAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "manual_payment_audits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "manual_payment_audits_paymentId_idx" ON "manual_payment_audits"("paymentId");

-- CreateIndex
CREATE INDEX "manual_payment_audits_actorId_idx" ON "manual_payment_audits"("actorId");

-- CreateIndex
CREATE INDEX "manual_payment_audits_createdAt_idx" ON "manual_payment_audits"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "payments_offlineReference_key" ON "payments"("offlineReference");

-- AddForeignKey
ALTER TABLE "manual_payment_audits" ADD CONSTRAINT "manual_payment_audits_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manual_payment_audits" ADD CONSTRAINT "manual_payment_audits_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
