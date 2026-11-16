-- برنامج السفراء 1.80.0: محادثات السفراء (مجموعة + مراسلة خاصة مع الإدارة)،
-- خصم السفير الشخصي، وسجل تدقيق البرنامج.
--
-- إضافية بالكامل: أنواع وجداول جديدة وعمودان اختياريان على "coupons" بقيمة
-- افتراضية. لا حذف ولا إعادة كتابة لجدول قائم، فتُطبَّق والتطبيق يعمل.
--
-- التراجع (يدوي، لا يمسّ بيانات قائمة قبل هذه الهجرة):
--   DROP TRIGGER IF EXISTS ambassador_audit_events_append_only ON "ambassador_audit_events";
--   DROP FUNCTION IF EXISTS ambassador_audit_events_reject_change();
--   DROP TABLE IF EXISTS "ambassador_chat_reports", "ambassador_chat_members",
--     "ambassador_chat_messages", "ambassador_chat_threads", "ambassador_audit_events";
--   UPDATE "coupons" SET "isActive" = false WHERE "kind" = 'AMBASSADOR_PERSONAL';
--   DROP INDEX IF EXISTS "coupons_personal_owner_key", "coupons_kind_idx", "coupons_ownerUserId_idx";
--   ALTER TABLE "coupons" DROP CONSTRAINT IF EXISTS "coupons_ownerUserId_fkey",
--     DROP COLUMN IF EXISTS "ownerUserId", DROP COLUMN IF EXISTS "kind";
--   DROP TYPE IF EXISTS "AmbassadorChatReportStatus", "AmbassadorChatSenderKind",
--     "AmbassadorChatThreadKind", "CouponKind";
-- (الكوبونات الشخصية المستهلَكة تبقى صفوفاً معطّلة: سجل استهلاكها تاريخ مالي.)

-- CreateEnum
CREATE TYPE "CouponKind" AS ENUM ('GENERAL', 'AMBASSADOR_PERSONAL');

-- CreateEnum
CREATE TYPE "AmbassadorChatThreadKind" AS ENUM ('GROUP', 'DIRECT');

-- CreateEnum
CREATE TYPE "AmbassadorChatSenderKind" AS ENUM ('AMBASSADOR', 'ADMIN', 'OFFICIAL');

-- CreateEnum
CREATE TYPE "AmbassadorChatReportStatus" AS ENUM ('OPEN', 'ACTIONED', 'DISMISSED');

-- AlterTable
ALTER TABLE "coupons" ADD COLUMN     "kind" "CouponKind" NOT NULL DEFAULT 'GENERAL',
ADD COLUMN     "ownerUserId" UUID;

-- CreateTable
CREATE TABLE "ambassador_chat_threads" (
    "id" UUID NOT NULL,
    "kind" "AmbassadorChatThreadKind" NOT NULL,
    "ambassadorUserId" UUID,
    "lastSeq" INTEGER NOT NULL DEFAULT 0,
    "lastMessageAt" TIMESTAMP(3),
    "lastAmbassadorSeq" INTEGER NOT NULL DEFAULT 0,
    "adminLastReadSeq" INTEGER NOT NULL DEFAULT 0,
    "needsReply" BOOLEAN NOT NULL DEFAULT false,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ambassador_chat_threads_pkey" PRIMARY KEY ("id"),
    -- المجموعة بلا صاحب، والمحادثة الخاصة لها صاحب واحد دائماً.
    CONSTRAINT "ambassador_chat_threads_owner_matches_kind" CHECK (
      ("kind" = 'GROUP' AND "ambassadorUserId" IS NULL)
      OR ("kind" = 'DIRECT' AND "ambassadorUserId" IS NOT NULL)
    )
);

-- CreateTable
CREATE TABLE "ambassador_chat_messages" (
    "id" UUID NOT NULL,
    "threadId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "senderId" UUID NOT NULL,
    "senderKind" "AmbassadorChatSenderKind" NOT NULL,
    "body" TEXT NOT NULL,
    "replyToId" UUID,
    "clientMessageId" TEXT NOT NULL,
    "pinnedAt" TIMESTAMP(3),
    "pinnedById" UUID,
    "hiddenAt" TIMESTAMP(3),
    "hiddenById" UUID,
    "hiddenReason" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ambassador_chat_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ambassador_chat_messages_seq_positive" CHECK ("seq" > 0),
    -- حدّ الطول يُفرض في الخادم (٢٠٠٠)؛ هذا سقف دفاعي في القاعدة نفسها.
    CONSTRAINT "ambassador_chat_messages_body_bounds" CHECK (
      char_length("body") BETWEEN 1 AND 4000
    )
);

-- CreateTable
CREATE TABLE "ambassador_chat_members" (
    "id" UUID NOT NULL,
    "threadId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "lastReadSeq" INTEGER NOT NULL DEFAULT 0,
    "mutedUntil" TIMESTAMP(3),
    "mutedById" UUID,
    "muteReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ambassador_chat_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ambassador_chat_reports" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "reporterId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "AmbassadorChatReportStatus" NOT NULL DEFAULT 'OPEN',
    "handledById" UUID,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ambassador_chat_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ambassador_audit_events" (
    "id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "actorId" UUID,
    "targetUserId" UUID,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ambassador_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ambassador_chat_threads_ambassadorUserId_key" ON "ambassador_chat_threads"("ambassadorUserId");

-- CreateIndex
CREATE INDEX "ambassador_chat_threads_kind_lastMessageAt_idx" ON "ambassador_chat_threads"("kind", "lastMessageAt");

-- CreateIndex
CREATE INDEX "ambassador_chat_threads_kind_needsReply_idx" ON "ambassador_chat_threads"("kind", "needsReply");

-- مجموعة واحدة فقط: فهرس فريد جزئي لا يعبّر عنه مخطط Prisma.
CREATE UNIQUE INDEX "ambassador_chat_threads_single_group" ON "ambassador_chat_threads"("kind") WHERE "kind" = 'GROUP';

-- CreateIndex
CREATE INDEX "ambassador_chat_messages_threadId_pinnedAt_idx" ON "ambassador_chat_messages"("threadId", "pinnedAt");

-- CreateIndex
CREATE INDEX "ambassador_chat_messages_senderId_createdAt_idx" ON "ambassador_chat_messages"("senderId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ambassador_chat_messages_threadId_seq_key" ON "ambassador_chat_messages"("threadId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "ambassador_chat_messages_senderId_clientMessageId_key" ON "ambassador_chat_messages"("senderId", "clientMessageId");

-- CreateIndex
CREATE INDEX "ambassador_chat_members_userId_idx" ON "ambassador_chat_members"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ambassador_chat_members_threadId_userId_key" ON "ambassador_chat_members"("threadId", "userId");

-- CreateIndex
CREATE INDEX "ambassador_chat_reports_status_createdAt_idx" ON "ambassador_chat_reports"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ambassador_chat_reports_messageId_reporterId_key" ON "ambassador_chat_reports"("messageId", "reporterId");

-- CreateIndex
CREATE INDEX "ambassador_audit_events_action_createdAt_idx" ON "ambassador_audit_events"("action", "createdAt");

-- CreateIndex
CREATE INDEX "ambassador_audit_events_entityType_entityId_idx" ON "ambassador_audit_events"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "ambassador_audit_events_targetUserId_createdAt_idx" ON "ambassador_audit_events"("targetUserId", "createdAt");

-- CreateIndex
CREATE INDEX "ambassador_audit_events_createdAt_idx" ON "ambassador_audit_events"("createdAt");

-- CreateIndex
CREATE INDEX "coupons_kind_idx" ON "coupons"("kind");

-- CreateIndex
CREATE INDEX "coupons_ownerUserId_idx" ON "coupons"("ownerUserId");

-- كود شخصي واحد لكل سفير: القاعدة نفسها ترفض الثاني ولو تسابق طلبان.
CREATE UNIQUE INDEX "coupons_personal_owner_key" ON "coupons"("ownerUserId") WHERE "kind" = 'AMBASSADOR_PERSONAL';

-- AddForeignKey
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_chat_threads" ADD CONSTRAINT "ambassador_chat_threads_ambassadorUserId_fkey" FOREIGN KEY ("ambassadorUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_chat_messages" ADD CONSTRAINT "ambassador_chat_messages_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "ambassador_chat_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_chat_messages" ADD CONSTRAINT "ambassador_chat_messages_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_chat_messages" ADD CONSTRAINT "ambassador_chat_messages_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "ambassador_chat_messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_chat_members" ADD CONSTRAINT "ambassador_chat_members_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "ambassador_chat_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_chat_members" ADD CONSTRAINT "ambassador_chat_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_chat_reports" ADD CONSTRAINT "ambassador_chat_reports_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ambassador_chat_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_chat_reports" ADD CONSTRAINT "ambassador_chat_reports_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- سجل التدقيق يُلحَق به فقط: لا تعديل ولا حذف من أي مسار تطبيقي.
CREATE FUNCTION ambassador_audit_events_reject_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ambassador_audit_events is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ambassador_audit_events_append_only
  BEFORE UPDATE OR DELETE ON "ambassador_audit_events"
  FOR EACH ROW EXECUTE FUNCTION ambassador_audit_events_reject_change();

-- مجتمع سفراء إترا: الصفّ الوحيد للمجموعة بمعرّف ثابت يعرفه التطبيق.
-- متكرّر الأمان: إعادة تشغيل الهجرة يدوياً لا تُنشئ مجموعة ثانية.
INSERT INTO "ambassador_chat_threads" ("id", "kind", "updatedAt")
VALUES ('a0b0c0d0-0000-4000-8000-00000000a001', 'GROUP', CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;
