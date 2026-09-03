-- CreateTable
CREATE TABLE "payment_refund_audits" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "actorId" UUID,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "overridden" BOOLEAN NOT NULL DEFAULT false,
    "outsideWindow" BOOLEAN NOT NULL,
    "bootcampStarted" BOOLEAN NOT NULL,
    "daysSincePayment" INTEGER,
    "progressPercent" INTEGER,
    "watchedSeconds" INTEGER,
    "amount" DECIMAL(10,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_refund_audits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_refund_audits_paymentId_idx" ON "payment_refund_audits"("paymentId");

-- CreateIndex
CREATE INDEX "payment_refund_audits_overridden_createdAt_idx" ON "payment_refund_audits"("overridden", "createdAt");

-- CreateIndex
CREATE INDEX "payment_refund_audits_createdAt_idx" ON "payment_refund_audits"("createdAt");

-- AddForeignKey
ALTER TABLE "payment_refund_audits" ADD CONSTRAINT "payment_refund_audits_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_refund_audits" ADD CONSTRAINT "payment_refund_audits_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
