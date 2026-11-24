CREATE TABLE "network_live_labs" (
  "id" UUID NOT NULL PRIMARY KEY,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "courseId" UUID,
  "trackId" UUID,
  "mentorIds" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  "published" BOOLEAN NOT NULL DEFAULT false,
  "revision" INTEGER NOT NULL DEFAULT 0,
  "createdById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "network_live_scope" CHECK (("courseId" IS NULL) <> ("trackId" IS NULL))
);
CREATE TABLE "network_live_attempts" (
  "id" UUID NOT NULL PRIMARY KEY,
  "labId" UUID NOT NULL REFERENCES "network_live_labs"("id") ON DELETE RESTRICT,
  "userId" UUID NOT NULL,
  "preview" BOOLEAN NOT NULL DEFAULT false,
  "state" TEXT NOT NULL DEFAULT 'starting',
  "score" INTEGER,
  "passed" BOOLEAN,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "network_live_attempts_userId_state_idx" ON "network_live_attempts"("userId", "state");
CREATE INDEX "network_live_attempts_labId_createdAt_idx" ON "network_live_attempts"("labId", "createdAt");
