ALTER TABLE "payments"
  ADD COLUMN "earningMentorId" UUID,
  ADD COLUMN "mentorSharePctSnapshot" DECIMAL(5, 2),
  ADD COLUMN "mentorShareAmount" DECIMAL(10, 2);

CREATE INDEX "payments_earningMentorId_status_paidAt_idx"
  ON "payments"("earningMentorId", "status", "paidAt");
