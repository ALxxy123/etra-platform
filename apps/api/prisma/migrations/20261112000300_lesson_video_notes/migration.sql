CREATE TABLE "lesson_video_notes" (
    "id" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "lessonId" UUID NOT NULL,
    "atSecond" INTEGER NOT NULL,
    "body" VARCHAR(500) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "lesson_video_notes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lesson_video_notes_atSecond_check" CHECK ("atSecond" BETWEEN 0 AND 86400)
);

CREATE UNIQUE INDEX "lesson_video_notes_studentId_lessonId_atSecond_key" ON "lesson_video_notes"("studentId", "lessonId", "atSecond");
CREATE INDEX "lesson_video_notes_lessonId_idx" ON "lesson_video_notes"("lessonId");
ALTER TABLE "lesson_video_notes" ADD CONSTRAINT "lesson_video_notes_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "lesson_video_notes" ADD CONSTRAINT "lesson_video_notes_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
