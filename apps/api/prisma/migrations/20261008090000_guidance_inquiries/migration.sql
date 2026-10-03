-- «إرشاد إترا» — أسئلة الطالب لمرشده وعدّاد مستوى الخدمة (§32).
-- إضافية بالكامل: جدولان ونوعان، ومُشغّل على جدول إرشاد جديد.
-- لا مساس بجداول المنصة ولا بجداول الإرشاد القائمة.
-- التراجع: docs/guidance/migrations/20261008090000_guidance_inquiries.rollback.sql

-- CreateEnum
CREATE TYPE "GuidanceInquiryStatus" AS ENUM ('WAITING_MENTOR', 'WAITING_STUDENT', 'ANSWERED', 'CLOSED');

-- CreateEnum
CREATE TYPE "GuidanceInquiryMessageKind" AS ENUM ('QUESTION', 'REPLY', 'INFO_REQUEST', 'FOLLOW_UP');

-- CreateTable
CREATE TABLE "guidance_inquiries" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "milestoneId" UUID,
    "subject" TEXT NOT NULL,
    "status" "GuidanceInquiryStatus" NOT NULL DEFAULT 'WAITING_MENTOR',
    "slaMinutes" INTEGER NOT NULL,
    "cycleStartedAt" TIMESTAMP(3),
    "cycleElapsedMinutes" INTEGER NOT NULL DEFAULT 0,
    "firstReplyAt" TIMESTAMP(3),
    "firstResponseMinutes" INTEGER,
    "escalatedAt" TIMESTAMP(3),
    "breachedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedById" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_inquiries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_inquiry_messages" (
    "id" UUID NOT NULL,
    "inquiryId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "kind" "GuidanceInquiryMessageKind" NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_inquiry_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guidance_inquiries_enrollmentId_createdAt_idx" ON "guidance_inquiries"("enrollmentId", "createdAt");

-- CreateIndex
CREATE INDEX "guidance_inquiries_status_cycleStartedAt_idx" ON "guidance_inquiries"("status", "cycleStartedAt");

-- CreateIndex
CREATE INDEX "guidance_inquiry_messages_inquiryId_createdAt_idx" ON "guidance_inquiry_messages"("inquiryId", "createdAt");

-- AddForeignKey
ALTER TABLE "guidance_inquiries" ADD CONSTRAINT "guidance_inquiries_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_inquiries" ADD CONSTRAINT "guidance_inquiries_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "guidance_milestones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_inquiries" ADD CONSTRAINT "guidance_inquiries_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_inquiries" ADD CONSTRAINT "guidance_inquiries_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_inquiry_messages" ADD CONSTRAINT "guidance_inquiry_messages_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "guidance_inquiries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_inquiry_messages" ADD CONSTRAINT "guidance_inquiry_messages_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ───── مكتوب يدوياً: ما لا يعبّر عنه Prisma ─────

ALTER TABLE "guidance_inquiries" ADD CONSTRAINT "guidance_inquiries_sla_positive"
  CHECK ("slaMinutes" > 0 AND "cycleElapsedMinutes" >= 0);
-- العدّاد يعمل والسؤال عند المرشد وحده: لا عدّاد على سؤال ينتظر الطالب أو أُجيب أو أُغلق.
ALTER TABLE "guidance_inquiries" ADD CONSTRAINT "guidance_inquiries_clock"
  CHECK (("status" = 'WAITING_MENTOR') = ("cycleStartedAt" IS NOT NULL));
ALTER TABLE "guidance_inquiries" ADD CONSTRAINT "guidance_inquiries_closed"
  CHECK (("status" = 'CLOSED') = ("closedAt" IS NOT NULL));
ALTER TABLE "guidance_inquiries" ADD CONSTRAINT "guidance_inquiries_first_reply"
  CHECK (("firstReplyAt" IS NULL) = ("firstResponseMinutes" IS NULL));

-- رسائل السؤال للإضافة فقط: لا تعديل ولا حذف — السجل الذي يُقاس عليه مستوى الخدمة.
CREATE FUNCTION guidance_inquiry_messages_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'guidance inquiry messages are append-only' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER "guidance_inquiry_messages_append_only" BEFORE UPDATE OR DELETE ON "guidance_inquiry_messages"
  FOR EACH ROW EXECUTE FUNCTION guidance_inquiry_messages_append_only();
