ALTER TABLE "users" ADD COLUMN "learningLeaderboardOptIn" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "lesson_progress_completed_activity_idx" ON "lesson_progress" ("completedAt", "studentId")
  WHERE "status" = 'COMPLETED' AND "completedAt" IS NOT NULL;
CREATE INDEX "assignment_submissions_learning_activity_idx" ON "assignment_submissions" ("submittedAt", "studentId")
  WHERE "submittedAt" IS NOT NULL;
