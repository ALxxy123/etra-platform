-- تكامل Discord (إضافي بالكامل): حسابات مربوطة، إعداد المعسكر، سجلّ الأدوار، وحالات OAuth.
-- لا يعدّل جدولاً قائماً ولا يحذف بيانات. معرّفات Discord نصوص (TEXT) لا أرقام.
-- CreateEnum
CREATE TYPE "DiscordRoleAction" AS ENUM ('GRANT', 'REVOKE');

-- CreateEnum
CREATE TYPE "DiscordSyncStatus" AS ENUM ('PENDING', 'SYNCED', 'FAILED');

-- CreateTable
CREATE TABLE "discord_accounts" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "discordUserId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "globalName" TEXT,
    "avatarHash" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "discord_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bootcamp_discord_configs" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "guildId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "liveChannelId" TEXT NOT NULL,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bootcamp_discord_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discord_role_grants" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "discordUserId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "action" "DiscordRoleAction" NOT NULL,
    "status" "DiscordSyncStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "nextAttemptAt" TIMESTAMP(3),
    "syncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "discord_role_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discord_oauth_states" (
    "id" UUID NOT NULL,
    "stateHash" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "courseId" UUID,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "discord_oauth_states_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "discord_accounts_userId_key" ON "discord_accounts"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "discord_accounts_discordUserId_key" ON "discord_accounts"("discordUserId");

-- CreateIndex
CREATE UNIQUE INDEX "bootcamp_discord_configs_courseId_key" ON "bootcamp_discord_configs"("courseId");

-- CreateIndex
CREATE INDEX "discord_role_grants_courseId_status_idx" ON "discord_role_grants"("courseId", "status");

-- CreateIndex
CREATE INDEX "discord_role_grants_status_nextAttemptAt_idx" ON "discord_role_grants"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "discord_role_grants_userId_courseId_key" ON "discord_role_grants"("userId", "courseId");

-- CreateIndex
CREATE UNIQUE INDEX "discord_oauth_states_stateHash_key" ON "discord_oauth_states"("stateHash");

-- CreateIndex
CREATE INDEX "discord_oauth_states_userId_idx" ON "discord_oauth_states"("userId");

-- CreateIndex
CREATE INDEX "discord_oauth_states_expiresAt_idx" ON "discord_oauth_states"("expiresAt");

-- AddForeignKey
ALTER TABLE "discord_accounts" ADD CONSTRAINT "discord_accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bootcamp_discord_configs" ADD CONSTRAINT "bootcamp_discord_configs_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discord_role_grants" ADD CONSTRAINT "discord_role_grants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discord_role_grants" ADD CONSTRAINT "discord_role_grants_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discord_oauth_states" ADD CONSTRAINT "discord_oauth_states_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
