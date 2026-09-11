-- رسائل رحلة المتعلّم: صندوق صادر دائم، وتفضيلات، وإيقاف قواعد، وتدقيق، وحالة المحرك.
-- إضافية بالكامل: لا تمسّ جداول قائمة.

-- CreateEnum
CREATE TYPE "LifecycleMessageStatus" AS ENUM ('SCHEDULED', 'PROCESSING', 'ACCEPTED', 'DRY_RUN', 'CANCELLED', 'FAILED', 'UNCERTAIN');

-- CreateEnum
CREATE TYPE "LifecycleCategory" AS ENUM ('SERVICE', 'REMINDER', 'MOTIVATION');

-- CreateTable
CREATE TABLE "lifecycle_messages" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "enrollmentId" UUID,
    "kind" TEXT NOT NULL,
    "category" "LifecycleCategory" NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "status" "LifecycleMessageStatus" NOT NULL DEFAULT 'SCHEDULED',
    "scheduledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "dispatchStartedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lifecycle_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lifecycle_preferences" (
    "userId" UUID NOT NULL,
    "reminders" BOOLEAN NOT NULL DEFAULT true,
    "motivation" BOOLEAN NOT NULL DEFAULT true,
    "news" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lifecycle_preferences_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "lifecycle_rules" (
    "kind" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lifecycle_rules_pkey" PRIMARY KEY ("kind")
);

-- CreateTable
CREATE TABLE "lifecycle_audits" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lifecycle_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lifecycle_state" (
    "key" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lifecycle_state_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "lifecycle_messages_dedupeKey_key" ON "lifecycle_messages"("dedupeKey");

-- CreateIndex
CREATE INDEX "lifecycle_messages_status_scheduledAt_idx" ON "lifecycle_messages"("status", "scheduledAt");

-- CreateIndex
CREATE INDEX "lifecycle_messages_userId_category_acceptedAt_idx" ON "lifecycle_messages"("userId", "category", "acceptedAt");

-- CreateIndex
CREATE INDEX "lifecycle_messages_enrollmentId_idx" ON "lifecycle_messages"("enrollmentId");

-- CreateIndex
CREATE INDEX "lifecycle_messages_kind_createdAt_idx" ON "lifecycle_messages"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "lifecycle_audits_target_createdAt_idx" ON "lifecycle_audits"("target", "createdAt");

