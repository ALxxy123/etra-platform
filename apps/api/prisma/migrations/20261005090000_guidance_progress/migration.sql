-- «إرشاد إترا» — تقدّم المراحل وسجلّ انتقالاتها، وأدلة المهارات، والاعتراض على المراجعة.
-- إضافية بالكامل: أربعة جداول ونوعان، وعمود اختياري على guidance_reviews، ومُشغّل
-- على جدول إرشاد جديد. لا مساس بجداول المنصة.
-- التراجع: docs/guidance/migrations/20261005090000_guidance_progress.rollback.sql

-- CreateEnum
CREATE TYPE "GuidanceMilestoneStatus" AS ENUM ('LOCKED', 'AVAILABLE', 'IN_PROGRESS', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'PASSED');

-- CreateEnum
CREATE TYPE "GuidanceAppealStatus" AS ENUM ('OPEN', 'UPHELD', 'OVERTURNED');

-- AlterTable
ALTER TABLE "guidance_reviews" ADD COLUMN     "dueAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "guidance_milestone_progress" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "milestoneId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "inPlan" BOOLEAN NOT NULL DEFAULT true,
    "status" "GuidanceMilestoneStatus" NOT NULL DEFAULT 'LOCKED',
    "attemptsAllowed" INTEGER NOT NULL DEFAULT 3,
    "attemptsUsed" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "passedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_milestone_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_progress_events" (
    "id" UUID NOT NULL,
    "progressId" UUID NOT NULL,
    "fromStatus" "GuidanceMilestoneStatus",
    "toStatus" "GuidanceMilestoneStatus" NOT NULL,
    "kind" TEXT NOT NULL,
    "actorId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_progress_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_skill_evidence" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "skillId" UUID NOT NULL,
    "submissionId" UUID NOT NULL,
    "reviewId" UUID NOT NULL,
    "level" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_skill_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_review_appeals" (
    "id" UUID NOT NULL,
    "reviewId" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "GuidanceAppealStatus" NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "resolvedById" UUID,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_review_appeals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guidance_milestone_progress_enrollmentId_position_idx" ON "guidance_milestone_progress"("enrollmentId", "position");

-- CreateIndex
CREATE INDEX "guidance_milestone_progress_status_idx" ON "guidance_milestone_progress"("status");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_milestone_progress_enrollmentId_milestoneId_key" ON "guidance_milestone_progress"("enrollmentId", "milestoneId");

-- CreateIndex
CREATE INDEX "guidance_progress_events_progressId_createdAt_idx" ON "guidance_progress_events"("progressId", "createdAt");

-- CreateIndex
CREATE INDEX "guidance_skill_evidence_enrollmentId_skillId_idx" ON "guidance_skill_evidence"("enrollmentId", "skillId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_skill_evidence_submissionId_skillId_key" ON "guidance_skill_evidence"("submissionId", "skillId");

-- CreateIndex
CREATE INDEX "guidance_review_appeals_status_createdAt_idx" ON "guidance_review_appeals"("status", "createdAt");

-- CreateIndex
CREATE INDEX "guidance_review_appeals_reviewId_idx" ON "guidance_review_appeals"("reviewId");

-- AddForeignKey
ALTER TABLE "guidance_milestone_progress" ADD CONSTRAINT "guidance_milestone_progress_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_milestone_progress" ADD CONSTRAINT "guidance_milestone_progress_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "guidance_milestones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_progress_events" ADD CONSTRAINT "guidance_progress_events_progressId_fkey" FOREIGN KEY ("progressId") REFERENCES "guidance_milestone_progress"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_progress_events" ADD CONSTRAINT "guidance_progress_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_skill_evidence" ADD CONSTRAINT "guidance_skill_evidence_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_skill_evidence" ADD CONSTRAINT "guidance_skill_evidence_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "guidance_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_skill_evidence" ADD CONSTRAINT "guidance_skill_evidence_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "guidance_submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_skill_evidence" ADD CONSTRAINT "guidance_skill_evidence_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "guidance_reviews"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_review_appeals" ADD CONSTRAINT "guidance_review_appeals_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "guidance_reviews"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_review_appeals" ADD CONSTRAINT "guidance_review_appeals_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_review_appeals" ADD CONSTRAINT "guidance_review_appeals_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ───── مكتوب يدوياً: ما لا يعبّر عنه Prisma ─────

-- اعتراض مفتوح واحد لكل مراجعة.
CREATE UNIQUE INDEX "guidance_review_appeals_one_open" ON "guidance_review_appeals"("reviewId") WHERE "status" = 'OPEN';

ALTER TABLE "guidance_milestone_progress" ADD CONSTRAINT "guidance_milestone_progress_attempts"
  CHECK ("attemptsUsed" >= 0 AND "attemptsAllowed" >= 1 AND "attemptsUsed" <= "attemptsAllowed");
ALTER TABLE "guidance_milestone_progress" ADD CONSTRAINT "guidance_milestone_progress_passed"
  CHECK (("status" = 'PASSED') = ("passedAt" IS NOT NULL));
ALTER TABLE "guidance_milestone_progress" ADD CONSTRAINT "guidance_milestone_progress_position"
  CHECK ("position" >= 1);

ALTER TABLE "guidance_skill_evidence" ADD CONSTRAINT "guidance_skill_evidence_level"
  CHECK ("level" BETWEEN 1 AND 5);

ALTER TABLE "guidance_review_appeals" ADD CONSTRAINT "guidance_review_appeals_resolved"
  CHECK (("status" = 'OPEN') = ("resolvedAt" IS NULL AND "resolution" IS NULL));
ALTER TABLE "guidance_review_appeals" ADD CONSTRAINT "guidance_review_appeals_reason_length"
  CHECK (char_length("reason") BETWEEN 20 AND 2000);

-- سجلّ الانتقالات للإضافة فقط: لا تعديل ولا حذف.
CREATE FUNCTION guidance_progress_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'guidance progress events are append-only' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER "guidance_progress_events_append_only" BEFORE UPDATE OR DELETE ON "guidance_progress_events"
  FOR EACH ROW EXECUTE FUNCTION guidance_progress_events_append_only();
