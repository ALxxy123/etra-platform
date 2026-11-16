CREATE TYPE "LiveRecordingState" AS ENUM ('PENDING', 'READY', 'FAILED');
CREATE TABLE "live_recording_segments" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "roomName" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "state" "LiveRecordingState" NOT NULL DEFAULT 'PENDING',
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "live_recording_segments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "live_recording_segments_roomName_key" ON "live_recording_segments"("roomName");
CREATE UNIQUE INDEX "live_recording_segments_objectKey_key" ON "live_recording_segments"("objectKey");
CREATE INDEX "live_recording_segments_state_checkedAt_idx" ON "live_recording_segments"("state", "checkedAt");
CREATE INDEX "live_recording_segments_sessionId_createdAt_idx" ON "live_recording_segments"("sessionId", "createdAt");
ALTER TABLE "live_recording_segments" ADD CONSTRAINT "live_recording_segments_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "live_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
