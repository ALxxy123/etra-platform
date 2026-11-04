-- 1.59.0 — رسائل المرشد البريدية لمشتركي معسكره.
--
-- Expand-only: جدولان جديدان فقط، ولا تعديل على جدول قائم. الإصدار المنشور
-- (1.58.x) لا يعرفهما فالهجرة آمنة قبل نشر الكود.
-- الرجوع: الكود القديم يتجاهل الجدولين؛ لا يلزم حذف شيء.

-- CreateTable
CREATE TABLE "mentor_bootcamp_messages" (
    "id" UUID NOT NULL,
    "mentorId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "recipientCount" INTEGER NOT NULL DEFAULT 0,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mentor_bootcamp_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_bootcamp_message_deliveries" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "AnnouncementDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mentor_bootcamp_message_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mentor_bootcamp_messages_mentorId_createdAt_idx" ON "mentor_bootcamp_messages"("mentorId", "createdAt");

-- CreateIndex
CREATE INDEX "mentor_bootcamp_messages_courseId_createdAt_idx" ON "mentor_bootcamp_messages"("courseId", "createdAt");

-- CreateIndex
CREATE INDEX "mentor_bootcamp_message_deliveries_status_nextAttemptAt_idx" ON "mentor_bootcamp_message_deliveries"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "mentor_bootcamp_message_deliveries_userId_idx" ON "mentor_bootcamp_message_deliveries"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "mentor_bootcamp_message_deliveries_messageId_userId_key" ON "mentor_bootcamp_message_deliveries"("messageId", "userId");

-- AddForeignKey
ALTER TABLE "mentor_bootcamp_messages" ADD CONSTRAINT "mentor_bootcamp_messages_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_bootcamp_messages" ADD CONSTRAINT "mentor_bootcamp_messages_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_bootcamp_message_deliveries" ADD CONSTRAINT "mentor_bootcamp_message_deliveries_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "mentor_bootcamp_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_bootcamp_message_deliveries" ADD CONSTRAINT "mentor_bootcamp_message_deliveries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
