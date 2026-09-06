ALTER TABLE "users" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "refresh_tokens" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "lesson_video_uploads" ADD COLUMN "cleanupRetryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE TABLE "video_upload_intents" (
 "id" UUID NOT NULL PRIMARY KEY,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "cleanupAfter" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "video_upload_intents_cleanupAfter_idx" ON "video_upload_intents"("cleanupAfter");
