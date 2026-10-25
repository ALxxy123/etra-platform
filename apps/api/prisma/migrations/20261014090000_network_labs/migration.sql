CREATE TABLE "network_lab_attempts" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "courseId" UUID,
  "scenarioId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'active',
  "payload" JSONB NOT NULL,
  "score" INTEGER,
  "passed" BOOLEAN,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "submittedAt" TIMESTAMP(3),
  CONSTRAINT "network_lab_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "network_lab_status_check" CHECK ("status" IN ('active', 'submitted')),
  CONSTRAINT "network_lab_score_check" CHECK ("score" IS NULL OR "score" BETWEEN 0 AND 100),
  CONSTRAINT "network_lab_revision_check" CHECK ("revision" >= 0)
);
CREATE INDEX "network_lab_attempts_userId_createdAt_idx" ON "network_lab_attempts"("userId", "createdAt");
CREATE INDEX "network_lab_attempts_userId_status_idx" ON "network_lab_attempts"("userId", "status");
