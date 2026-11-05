-- 1.65.0: optional admin self-approval for wallet credits (WALLET_ALLOW_SELF_APPROVAL).
-- Relaxes only the "approver <> requester" part of two CHECK constraints; the API decides
-- whether self-approval is on. Approver <> beneficiary stays enforced here and in triggers.
-- No rows are modified; re-adding the looser constraints validates existing rows trivially.
ALTER TABLE "student_wallet_adjustments"
  DROP CONSTRAINT "sw_adjustment_independent",
  ADD CONSTRAINT "sw_adjustment_independent" CHECK ("approvedById" IS NULL OR "approvedById" <> "userId");

ALTER TABLE "student_wallet_grants"
  DROP CONSTRAINT "sw_grant_approval",
  ADD CONSTRAINT "sw_grant_approval" CHECK (("approvedById" IS NULL AND "approvedAt" IS NULL AND status IN ('DRAFT','PENDING','CANCELLED')) OR ("approvedById" IS NOT NULL AND "approvedAt" IS NOT NULL AND status IN ('APPROVED','PROCESSING','COMPLETED','REVIEW','CLOSED')));
