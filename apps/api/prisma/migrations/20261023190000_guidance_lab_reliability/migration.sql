-- Recoverable archive only: no content, scores, or attempts are deleted.
ALTER TABLE "guidance_lab_attempts" ADD COLUMN "archivedAt" TIMESTAMP(3);
CREATE INDEX "guidance_lab_attempts_userId_labId_status_archivedAt_idx"
ON "guidance_lab_attempts"("userId","labId","status","archivedAt");
