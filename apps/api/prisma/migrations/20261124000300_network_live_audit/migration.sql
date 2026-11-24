-- 1.93.0: command audit trail for Cisco lab attempts. Additive only.
CREATE TABLE "network_live_commands" (
  "id" UUID NOT NULL PRIMARY KEY,
  "attemptId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "node" TEXT NOT NULL,
  "command" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "network_live_commands_attemptId_fkey" FOREIGN KEY ("attemptId")
    REFERENCES "network_live_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "network_live_commands_attemptId_createdAt_idx" ON "network_live_commands"("attemptId", "createdAt");

-- Align the 1.91.0 foreign key with the Prisma schema (adds ON UPDATE CASCADE only).
ALTER TABLE "network_live_attempts" DROP CONSTRAINT "network_live_attempts_labId_fkey";
ALTER TABLE "network_live_attempts" ADD CONSTRAINT "network_live_attempts_labId_fkey" FOREIGN KEY ("labId")
  REFERENCES "network_live_labs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Attempts that outlived their window are reported as expired, not running.
UPDATE "network_live_attempts" SET "state" = 'expired', "updatedAt" = CURRENT_TIMESTAMP
  WHERE "state" IN ('starting', 'running') AND "expiresAt" <= CURRENT_TIMESTAMP;
