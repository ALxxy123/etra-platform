-- «إرشاد إترا» — مرشدو الإرشاد ومساراتهم وتعيينهم للاشتراكات.
-- إضافية بالكامل: ثلاثة جداول ونوعان جديدان. لا مساس بجداول المنصة (ملف مرشدي
-- المعسكرات mentor_profiles كما هو).
-- التراجع: docs/guidance/migrations/20261003120000_guidance_mentoring.rollback.sql

-- CreateEnum
CREATE TYPE "GuidanceMentorStatus" AS ENUM ('ACTIVE', 'PAUSED', 'RETIRED');

-- CreateEnum
CREATE TYPE "GuidanceAssignmentStatus" AS ENUM ('ACTIVE', 'ENDED');

-- CreateTable
CREATE TABLE "guidance_mentors" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "GuidanceMentorStatus" NOT NULL DEFAULT 'ACTIVE',
    "families" "GuidanceTrackFamily"[],
    "maxActive" INTEGER NOT NULL,
    "bio" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_mentors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_mentor_tracks" (
    "mentorId" UUID NOT NULL,
    "trackId" UUID NOT NULL,

    CONSTRAINT "guidance_mentor_tracks_pkey" PRIMARY KEY ("mentorId","trackId")
);

-- CreateTable
CREATE TABLE "guidance_mentor_assignments" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "mentorId" UUID NOT NULL,
    "status" "GuidanceAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "reason" TEXT NOT NULL,
    "assignedById" UUID NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,
    "endedById" UUID,

    CONSTRAINT "guidance_mentor_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "guidance_mentors_userId_key" ON "guidance_mentors"("userId");

-- CreateIndex
CREATE INDEX "guidance_mentors_status_idx" ON "guidance_mentors"("status");

-- CreateIndex
CREATE INDEX "guidance_mentor_tracks_trackId_idx" ON "guidance_mentor_tracks"("trackId");

-- CreateIndex
CREATE INDEX "guidance_mentor_assignments_mentorId_status_idx" ON "guidance_mentor_assignments"("mentorId", "status");

-- CreateIndex
CREATE INDEX "guidance_mentor_assignments_enrollmentId_startedAt_idx" ON "guidance_mentor_assignments"("enrollmentId", "startedAt");

-- AddForeignKey
ALTER TABLE "guidance_mentors" ADD CONSTRAINT "guidance_mentors_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_mentors" ADD CONSTRAINT "guidance_mentors_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_mentor_tracks" ADD CONSTRAINT "guidance_mentor_tracks_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "guidance_mentors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_mentor_tracks" ADD CONSTRAINT "guidance_mentor_tracks_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "guidance_tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_mentor_assignments" ADD CONSTRAINT "guidance_mentor_assignments_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_mentor_assignments" ADD CONSTRAINT "guidance_mentor_assignments_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "guidance_mentors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_mentor_assignments" ADD CONSTRAINT "guidance_mentor_assignments_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_mentor_assignments" ADD CONSTRAINT "guidance_mentor_assignments_endedById_fkey" FOREIGN KEY ("endedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ───── مكتوب يدوياً: ما لا يعبّر عنه Prisma ─────

-- تعيين نشط واحد لكل اشتراك: التغيير يُنهي السابق في المعاملة نفسها.
CREATE UNIQUE INDEX "guidance_mentor_assignments_one_active" ON "guidance_mentor_assignments"("enrollmentId") WHERE "status" = 'ACTIVE';

-- المنتهي بتاريخ وسبب، والنشط بلا أيّ منهما.
ALTER TABLE "guidance_mentor_assignments" ADD CONSTRAINT "guidance_mentor_assignments_ended"
  CHECK (("status" = 'ACTIVE' AND "endedAt" IS NULL AND "endReason" IS NULL)
      OR ("status" = 'ENDED' AND "endedAt" IS NOT NULL AND "endReason" IS NOT NULL));

ALTER TABLE "guidance_mentor_assignments" ADD CONSTRAINT "guidance_mentor_assignments_reason_length"
  CHECK (char_length("reason") BETWEEN 10 AND 500);

ALTER TABLE "guidance_mentors" ADD CONSTRAINT "guidance_mentors_capacity"
  CHECK ("maxActive" BETWEEN 1 AND 60);

ALTER TABLE "guidance_mentors" ADD CONSTRAINT "guidance_mentors_has_family"
  CHECK (cardinality("families") >= 1);
