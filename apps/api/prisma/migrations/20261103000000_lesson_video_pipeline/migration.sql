-- 1.57.0 — مقاطع الدروس على CranL Storage + طابور الترميز.
--
-- Expand-only: أعمدة وجداول جديدة فقط، و`bunnyVideoId` يصير اختيارياً لرفعات
-- CranL. الإصدار المنشور (1.56.x) لا يقرأ شيئاً من الجديد ويكتب `bunnyVideoId`
-- دائماً، فالهجرة آمنة قبل نشر الكود. كل الرفعات القائمة تبقى BUNNY.
-- الرجوع: لا يلزم حذف شيء؛ الكود القديم يتجاهل الأعمدة الجديدة.

-- CreateEnum
CREATE TYPE "VideoStorageProvider" AS ENUM ('BUNNY', 'CRANL');

-- CreateEnum
CREATE TYPE "VideoProcessingStatus" AS ENUM ('UPLOADING', 'UPLOADED', 'QUEUED', 'PROCESSING', 'READY', 'FAILED');

-- AlterTable
ALTER TABLE "lessons" ADD COLUMN     "videoUploadId" UUID;

-- AlterTable
ALTER TABLE "lesson_video_uploads" ADD COLUMN     "clientRequestId" UUID,
ADD COLUMN     "lastPartBytes" INTEGER,
ADD COLUMN     "leaseExpiresAt" TIMESTAMP(3),
ADD COLUMN     "leaseOwner" TEXT,
ADD COLUMN     "manifestKey" TEXT,
ADD COLUMN     "multipartUploadId" TEXT,
ADD COLUMN     "nextAttemptAt" TIMESTAMP(3),
ADD COLUMN     "originalKey" TEXT,
ADD COLUMN     "outputSizeMb" INTEGER,
ADD COLUMN     "partCount" INTEGER,
ADD COLUMN     "partSizeBytes" INTEGER,
ADD COLUMN     "playbackFormat" TEXT,
ADD COLUMN     "processingAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "processingCompletedAt" TIMESTAMP(3),
ADD COLUMN     "processingError" TEXT,
ADD COLUMN     "processingErrorCode" TEXT,
ADD COLUMN     "processingNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "processingProgress" INTEGER,
ADD COLUMN     "processingStartedAt" TIMESTAMP(3),
ADD COLUMN     "processingStatus" "VideoProcessingStatus",
ADD COLUMN     "provider" "VideoStorageProvider" NOT NULL DEFAULT 'BUNNY',
ADD COLUMN     "renditions" JSONB,
ADD COLUMN     "sourceMeta" JSONB,
ADD COLUMN     "thumbnailKey" TEXT,
ALTER COLUMN "bunnyVideoId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "video_processing_attempts" (
    "id" UUID NOT NULL,
    "uploadId" UUID NOT NULL,
    "attempt" INTEGER NOT NULL,
    "workerId" TEXT NOT NULL,
    "outcome" TEXT NOT NULL DEFAULT 'RUNNING',
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "durationMs" INTEGER,

    CONSTRAINT "video_processing_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "video_worker_heartbeats" (
    "workerId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" TEXT NOT NULL,
    "ffmpegVersion" TEXT,
    "activeJobs" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "video_worker_heartbeats_pkey" PRIMARY KEY ("workerId")
);

-- CreateTable
CREATE TABLE "lesson_video_subtitles" (
    "id" UUID NOT NULL,
    "uploadId" UUID NOT NULL,
    "language" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lesson_video_subtitles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "video_processing_attempts_uploadId_idx" ON "video_processing_attempts"("uploadId");

-- CreateIndex
CREATE INDEX "video_processing_attempts_startedAt_idx" ON "video_processing_attempts"("startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_video_subtitles_uploadId_language_key" ON "lesson_video_subtitles"("uploadId", "language");

-- CreateIndex
CREATE UNIQUE INDEX "lessons_videoUploadId_key" ON "lessons"("videoUploadId");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_video_uploads_clientRequestId_key" ON "lesson_video_uploads"("clientRequestId");

-- CreateIndex
CREATE INDEX "lesson_video_uploads_provider_processingStatus_nextAttemptA_idx" ON "lesson_video_uploads"("provider", "processingStatus", "nextAttemptAt");

-- AddForeignKey
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_videoUploadId_fkey" FOREIGN KEY ("videoUploadId") REFERENCES "lesson_video_uploads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_processing_attempts" ADD CONSTRAINT "video_processing_attempts_uploadId_fkey" FOREIGN KEY ("uploadId") REFERENCES "lesson_video_uploads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_video_subtitles" ADD CONSTRAINT "lesson_video_subtitles_uploadId_fkey" FOREIGN KEY ("uploadId") REFERENCES "lesson_video_uploads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
