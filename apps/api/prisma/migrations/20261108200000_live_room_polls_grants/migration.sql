-- Live room polls and host-granted publishing (1.70.0). Additive only.

-- CreateTable
CREATE TABLE "live_room_polls" (
    "id" UUID NOT NULL,
    "roomKind" VARCHAR(16) NOT NULL,
    "roomRef" UUID NOT NULL,
    "question" VARCHAR(200) NOT NULL,
    "options" TEXT[],
    "createdByKey" VARCHAR(80) NOT NULL,
    "createdByName" VARCHAR(80) NOT NULL,
    "status" VARCHAR(8) NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "live_room_polls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "live_room_poll_votes" (
    "pollId" UUID NOT NULL,
    "voterKey" VARCHAR(80) NOT NULL,
    "option" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "live_room_poll_votes_pkey" PRIMARY KEY ("pollId","voterKey")
);

-- CreateTable
CREATE TABLE "live_room_grants" (
    "roomKind" VARCHAR(16) NOT NULL,
    "roomRef" UUID NOT NULL,
    "identity" VARCHAR(80) NOT NULL,
    "speak" BOOLEAN NOT NULL DEFAULT false,
    "share" BOOLEAN NOT NULL DEFAULT false,
    "grantedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "live_room_grants_pkey" PRIMARY KEY ("roomKind","roomRef","identity")
);

-- CreateIndex
CREATE INDEX "live_room_polls_roomKind_roomRef_createdAt_idx" ON "live_room_polls"("roomKind", "roomRef", "createdAt");

-- AddForeignKey
ALTER TABLE "live_room_poll_votes" ADD CONSTRAINT "live_room_poll_votes_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "live_room_polls"("id") ON DELETE CASCADE ON UPDATE CASCADE;
