-- استوديو الإعلانات (v1.19.0): صور، زر دعوة، معسكر مروَّج، قنوات، جدولة،
-- وصندوق صادر دائم لبريد الإعلانات بدل الإرسال داخل طلب النشر.
-- كل الأعمدة الجديدة لها قيمة افتراضية ⇒ الإعلانات القائمة سليمة كما هي.

-- CreateEnum
CREATE TYPE "AnnouncementDeliveryStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "announcements"
  ADD COLUMN "notifyInApp" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "sendEmail" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "imageUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "ctaLabel" TEXT,
  ADD COLUMN "ctaUrl" TEXT,
  ADD COLUMN "emailSubject" TEXT,
  ADD COLUMN "preheader" TEXT,
  ADD COLUMN "personalize" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "featuredCourseId" UUID,
  ADD COLUMN "excludeEnrolled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "scheduledAt" TIMESTAMP(3),
  ADD COLUMN "lastTestSentAt" TIMESTAMP(3),
  ADD COLUMN "emailQueuedCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "emailFailedCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "announcement_deliveries" (
    "id" UUID NOT NULL,
    "announcementId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "AnnouncementDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "announcement_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "announcements_isPublished_scheduledAt_idx" ON "announcements"("isPublished", "scheduledAt");

-- CreateIndex
CREATE INDEX "announcement_deliveries_status_nextAttemptAt_idx" ON "announcement_deliveries"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "announcement_deliveries_announcementId_userId_key" ON "announcement_deliveries"("announcementId", "userId");

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_featuredCourseId_fkey" FOREIGN KEY ("featuredCourseId") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_deliveries" ADD CONSTRAINT "announcement_deliveries_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_deliveries" ADD CONSTRAINT "announcement_deliveries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
