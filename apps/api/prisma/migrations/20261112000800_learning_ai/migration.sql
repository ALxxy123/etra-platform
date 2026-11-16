CREATE TABLE "learning_ai_usage" (
    "studentId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "requests" INTEGER NOT NULL,
    CONSTRAINT "learning_ai_usage_pkey" PRIMARY KEY ("studentId", "day"),
    CONSTRAINT "learning_ai_usage_requests_check" CHECK ("requests" > 0)
);
CREATE INDEX "learning_ai_usage_day_idx" ON "learning_ai_usage"("day");
ALTER TABLE "learning_ai_usage" ADD CONSTRAINT "learning_ai_usage_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
