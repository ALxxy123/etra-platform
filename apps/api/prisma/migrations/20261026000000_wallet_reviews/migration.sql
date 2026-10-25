-- 1.46.2: two-person reviews for hold releases and late external payments. Additive only.

-- CreateTable
CREATE TABLE "student_wallet_reviews" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "targetId" UUID NOT NULL,
    "paymentId" UUID,
    "userId" UUID NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" UUID NOT NULL,
    "decidedById" UUID,
    "reason" TEXT NOT NULL,
    "decisionNote" TEXT,
    "evidence" JSONB NOT NULL,
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_wallet_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "student_wallet_reviews_kind_status_createdAt_idx" ON "student_wallet_reviews"("kind", "status", "createdAt");

-- CreateIndex
CREATE INDEX "student_wallet_reviews_targetId_idx" ON "student_wallet_reviews"("targetId");

-- Integrity the application cannot be trusted to keep alone.
ALTER TABLE "student_wallet_reviews"
  ADD CONSTRAINT "sw_review_kind" CHECK (kind IN ('HOLD_RELEASE','LATE_PAYMENT_REFUND')),
  ADD CONSTRAINT "sw_review_status" CHECK (status IN ('PENDING','APPROVED','REJECTED','EXPIRED','EXECUTING','REVIEW')),
  ADD CONSTRAINT "sw_review_amount" CHECK ("amountMinor" > 0),
  -- The requester never decides, and the student never decides on their own money.
  ADD CONSTRAINT "sw_review_independent" CHECK ("decidedById" IS NULL OR ("decidedById" <> "requestedById" AND "decidedById" <> "userId")),
  ADD CONSTRAINT "sw_review_user_fk" FOREIGN KEY ("userId") REFERENCES users(id) ON DELETE RESTRICT;
-- One open request per target, and one executed decision per target, ever.
CREATE UNIQUE INDEX "sw_review_one_open" ON "student_wallet_reviews"("kind", "targetId") WHERE status IN ('PENDING','EXECUTING');
CREATE UNIQUE INDEX "sw_review_one_done" ON "student_wallet_reviews"("kind", "targetId") WHERE status = 'APPROVED';
CREATE TRIGGER sw_review_no_delete BEFORE DELETE ON student_wallet_reviews FOR EACH ROW EXECUTE FUNCTION sw_immutable();
