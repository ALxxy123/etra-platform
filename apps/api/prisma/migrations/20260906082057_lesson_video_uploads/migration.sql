-- CreateEnum
CREATE TYPE "LessonVideoStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'REPLACED');

-- CreateTable
CREATE TABLE "lesson_video_uploads" (
    "id" UUID NOT NULL,
    "lessonId" UUID NOT NULL,
    "uploadedById" UUID NOT NULL,
    "bunnyVideoId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "sizeMb" INTEGER,
    "durationSeconds" INTEGER NOT NULL DEFAULT 0,
    "status" "LessonVideoStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" UUID,
    "reviewNote" TEXT,
    "purgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lesson_video_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lesson_video_uploads_bunnyVideoId_key" ON "lesson_video_uploads"("bunnyVideoId");

-- CreateIndex
CREATE INDEX "lesson_video_uploads_status_createdAt_idx" ON "lesson_video_uploads"("status", "createdAt");

-- CreateIndex
CREATE INDEX "lesson_video_uploads_uploadedById_status_idx" ON "lesson_video_uploads"("uploadedById", "status");

-- CreateIndex
CREATE INDEX "lesson_video_uploads_lessonId_idx" ON "lesson_video_uploads"("lessonId");

-- AddForeignKey
ALTER TABLE "lesson_video_uploads" ADD CONSTRAINT "lesson_video_uploads_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_video_uploads" ADD CONSTRAINT "lesson_video_uploads_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_video_uploads" ADD CONSTRAINT "lesson_video_uploads_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
