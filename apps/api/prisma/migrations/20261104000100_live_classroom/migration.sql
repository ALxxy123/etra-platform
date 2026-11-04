CREATE TABLE "live_classrooms" (
  "sessionId" UUID NOT NULL PRIMARY KEY REFERENCES "live_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "roomName" TEXT NOT NULL UNIQUE,
  "state" TEXT NOT NULL DEFAULT 'RUNNING',
  "blockedUserIds" UUID[] NOT NULL DEFAULT '{}',
  "retiredRoomNames" TEXT[] NOT NULL DEFAULT '{}',
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3)
);
CREATE TABLE "live_classroom_admissions" (
  "sessionId" UUID NOT NULL REFERENCES "live_classrooms"("sessionId") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" UUID NOT NULL,
  "lastIssuedAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("sessionId", "userId")
);
