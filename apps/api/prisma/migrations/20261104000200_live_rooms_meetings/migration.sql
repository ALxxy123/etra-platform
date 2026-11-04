-- Live classroom 1.60.0: independent admin meetings, moderated room chat, presence/telemetry and audit.
-- Additive only: two nullable/defaulted columns on the unreleased live_classrooms table and new tables.
-- AlterTable
ALTER TABLE "live_classrooms" ADD COLUMN     "chatEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "endReason" VARCHAR(24);

-- CreateTable
CREATE TABLE "live_meetings" (
    "id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(1000),
    "hostId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'SCHEDULED',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "roomName" TEXT,
    "retiredRoomNames" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "allowGuests" BOOLEAN NOT NULL DEFAULT false,
    "lobbyEnabled" BOOLEAN NOT NULL DEFAULT true,
    "chatEnabled" BOOLEAN NOT NULL DEFAULT true,
    "participantsCanShare" BOOLEAN NOT NULL DEFAULT false,
    "maxParticipants" INTEGER NOT NULL DEFAULT 12,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "endReason" VARCHAR(24),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "live_meetings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "live_meeting_participants" (
    "id" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "userId" UUID,
    "guestName" VARCHAR(60),
    "guestKeyHash" CHAR(64),
    "role" VARCHAR(16) NOT NULL DEFAULT 'PARTICIPANT',
    "status" VARCHAR(16) NOT NULL DEFAULT 'INVITED',
    "inviteId" UUID,
    "lastIssuedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "decidedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "live_meeting_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "live_meeting_invites" (
    "id" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "label" VARCHAR(80),
    "allowGuests" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "maxUses" INTEGER,
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "live_meeting_invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "live_room_messages" (
    "id" UUID NOT NULL,
    "roomKind" VARCHAR(16) NOT NULL,
    "roomRef" UUID NOT NULL,
    "authorKey" VARCHAR(80) NOT NULL,
    "authorName" VARCHAR(80) NOT NULL,
    "authorRole" VARCHAR(16) NOT NULL,
    "kind" VARCHAR(16) NOT NULL DEFAULT 'MESSAGE',
    "body" VARCHAR(1000) NOT NULL,
    "answeredAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "live_room_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "live_room_hands" (
    "roomKind" VARCHAR(16) NOT NULL,
    "roomRef" UUID NOT NULL,
    "identity" VARCHAR(80) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "raisedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "live_room_hands_pkey" PRIMARY KEY ("roomKind","roomRef","identity")
);

-- CreateTable
CREATE TABLE "live_room_presence" (
    "id" UUID NOT NULL,
    "roomKind" VARCHAR(16) NOT NULL,
    "roomRef" UUID NOT NULL,
    "roomName" TEXT NOT NULL,
    "identity" VARCHAR(80) NOT NULL,
    "participantSid" VARCHAR(64) NOT NULL,
    "displayName" VARCHAR(80) NOT NULL,
    "role" VARCHAR(16) NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL,
    "leftAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "quality" VARCHAR(12),
    "packetLossPct" REAL,
    "jitterMs" REAL,
    "rttMs" REAL,
    "clientReconnects" INTEGER NOT NULL DEFAULT 0,
    "sampledAt" TIMESTAMP(3),

    CONSTRAINT "live_room_presence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "live_room_audits" (
    "id" UUID NOT NULL,
    "roomKind" VARCHAR(16) NOT NULL,
    "roomRef" UUID NOT NULL,
    "actorId" UUID,
    "actorRole" VARCHAR(16),
    "action" VARCHAR(40) NOT NULL,
    "targetIdentity" VARCHAR(80),
    "detail" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "live_room_audits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "live_meetings_roomName_key" ON "live_meetings"("roomName");

-- CreateIndex
CREATE INDEX "live_meetings_status_startsAt_idx" ON "live_meetings"("status", "startsAt");

-- CreateIndex
CREATE INDEX "live_meetings_hostId_idx" ON "live_meetings"("hostId");

-- CreateIndex
CREATE UNIQUE INDEX "live_meeting_participants_guestKeyHash_key" ON "live_meeting_participants"("guestKeyHash");

-- CreateIndex
CREATE INDEX "live_meeting_participants_meetingId_status_idx" ON "live_meeting_participants"("meetingId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "live_meeting_participants_meetingId_userId_key" ON "live_meeting_participants"("meetingId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "live_meeting_invites_tokenHash_key" ON "live_meeting_invites"("tokenHash");

-- CreateIndex
CREATE INDEX "live_meeting_invites_meetingId_idx" ON "live_meeting_invites"("meetingId");

-- CreateIndex
CREATE INDEX "live_room_messages_roomKind_roomRef_createdAt_idx" ON "live_room_messages"("roomKind", "roomRef", "createdAt");

-- CreateIndex
CREATE INDEX "live_room_messages_createdAt_idx" ON "live_room_messages"("createdAt");

-- CreateIndex
CREATE INDEX "live_room_presence_roomKind_roomRef_joinedAt_idx" ON "live_room_presence"("roomKind", "roomRef", "joinedAt");

-- CreateIndex
CREATE INDEX "live_room_presence_leftAt_idx" ON "live_room_presence"("leftAt");

-- CreateIndex
CREATE UNIQUE INDEX "live_room_presence_roomName_participantSid_key" ON "live_room_presence"("roomName", "participantSid");

-- CreateIndex
CREATE INDEX "live_room_audits_roomKind_roomRef_createdAt_idx" ON "live_room_audits"("roomKind", "roomRef", "createdAt");

-- CreateIndex
CREATE INDEX "live_room_audits_createdAt_idx" ON "live_room_audits"("createdAt");

-- AddForeignKey
ALTER TABLE "live_meetings" ADD CONSTRAINT "live_meetings_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_meetings" ADD CONSTRAINT "live_meetings_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_meeting_participants" ADD CONSTRAINT "live_meeting_participants_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "live_meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_meeting_participants" ADD CONSTRAINT "live_meeting_participants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_meeting_participants" ADD CONSTRAINT "live_meeting_participants_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "live_meeting_invites"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_meeting_invites" ADD CONSTRAINT "live_meeting_invites_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "live_meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

