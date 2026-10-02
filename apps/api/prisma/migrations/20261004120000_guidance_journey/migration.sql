-- «إرشاد إترا» — التسليمات ومراجعتها وخطة الطالب (التحدي الأساسي واعتماد الخطة).
-- إضافية بالكامل: أربعة جداول وأربعة أنواع ومُشغّلان على جداول الإرشاد الجديدة وحدها.
-- لا مساس بجداول المنصة.
-- التراجع: docs/guidance/migrations/20261004120000_guidance_journey.rollback.sql

-- CreateEnum
CREATE TYPE "GuidanceSubmissionKind" AS ENUM ('BASELINE', 'MILESTONE');

-- CreateEnum
CREATE TYPE "GuidanceSubmissionStatus" AS ENUM ('SUBMITTED', 'REVIEWED');

-- CreateEnum
CREATE TYPE "GuidanceReviewDecision" AS ENUM ('ASSESSED', 'PASSED', 'CHANGES_REQUESTED');

-- CreateEnum
CREATE TYPE "GuidancePlanStatus" AS ENUM ('DRAFT', 'PROPOSED', 'ACTIVE', 'SUPERSEDED');

-- CreateTable
CREATE TABLE "guidance_submissions" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "kind" "GuidanceSubmissionKind" NOT NULL,
    "challengeId" UUID,
    "milestoneId" UUID,
    "attempt" INTEGER NOT NULL,
    "evidence" JSONB NOT NULL,
    "note" TEXT,
    "status" "GuidanceSubmissionStatus" NOT NULL DEFAULT 'SUBMITTED',
    "submittedById" UUID NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_reviews" (
    "id" UUID NOT NULL,
    "submissionId" UUID NOT NULL,
    "reviewerId" UUID NOT NULL,
    "decision" "GuidanceReviewDecision" NOT NULL,
    "scores" JSONB NOT NULL,
    "scorePercent" INTEGER,
    "criticalMet" BOOLEAN,
    "startLevelKey" TEXT,
    "feedback" TEXT NOT NULL,
    "internalNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_plans" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "status" "GuidancePlanStatus" NOT NULL DEFAULT 'DRAFT',
    "startLevelKey" TEXT NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "reason" TEXT,
    "changeRequest" TEXT,
    "createdById" UUID NOT NULL,
    "proposedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "supersededAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_plan_items" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "milestoneId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "estimatedHours" INTEGER NOT NULL,
    "isRequired" BOOLEAN NOT NULL,
    "targetWeek" INTEGER,
    "note" TEXT,

    CONSTRAINT "guidance_plan_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guidance_submissions_enrollmentId_kind_submittedAt_idx" ON "guidance_submissions"("enrollmentId", "kind", "submittedAt");

-- CreateIndex
CREATE INDEX "guidance_submissions_status_submittedAt_idx" ON "guidance_submissions"("status", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_reviews_submissionId_key" ON "guidance_reviews"("submissionId");

-- CreateIndex
CREATE INDEX "guidance_reviews_reviewerId_createdAt_idx" ON "guidance_reviews"("reviewerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_plans_enrollmentId_version_key" ON "guidance_plans"("enrollmentId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_plan_items_planId_position_key" ON "guidance_plan_items"("planId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_plan_items_planId_milestoneId_key" ON "guidance_plan_items"("planId", "milestoneId");

-- AddForeignKey
ALTER TABLE "guidance_submissions" ADD CONSTRAINT "guidance_submissions_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_submissions" ADD CONSTRAINT "guidance_submissions_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "guidance_challenges"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_submissions" ADD CONSTRAINT "guidance_submissions_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "guidance_milestones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_submissions" ADD CONSTRAINT "guidance_submissions_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_reviews" ADD CONSTRAINT "guidance_reviews_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "guidance_submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_reviews" ADD CONSTRAINT "guidance_reviews_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_plans" ADD CONSTRAINT "guidance_plans_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_plans" ADD CONSTRAINT "guidance_plans_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_plan_items" ADD CONSTRAINT "guidance_plan_items_planId_fkey" FOREIGN KEY ("planId") REFERENCES "guidance_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_plan_items" ADD CONSTRAINT "guidance_plan_items_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "guidance_milestones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ───── مكتوب يدوياً: ما لا يعبّر عنه Prisma ─────

-- محاولة فريدة لكل تحدٍّ أساسي، وتسليم واحد ينتظر المراجعة لكل نوع/مرحلة في الاشتراك.
CREATE UNIQUE INDEX "guidance_submissions_baseline_attempt" ON "guidance_submissions"("enrollmentId", "challengeId", "attempt") WHERE "kind" = 'BASELINE';
CREATE UNIQUE INDEX "guidance_submissions_milestone_attempt" ON "guidance_submissions"("enrollmentId", "milestoneId", "attempt") WHERE "kind" = 'MILESTONE';
CREATE UNIQUE INDEX "guidance_submissions_one_pending" ON "guidance_submissions"("enrollmentId", "kind", COALESCE("milestoneId", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "status" = 'SUBMITTED';

-- خطة معتمدة واحدة، ومسودة أو مقترحة واحدة، لكل اشتراك.
CREATE UNIQUE INDEX "guidance_plans_one_active" ON "guidance_plans"("enrollmentId") WHERE "status" = 'ACTIVE';
CREATE UNIQUE INDEX "guidance_plans_one_open" ON "guidance_plans"("enrollmentId") WHERE "status" IN ('DRAFT', 'PROPOSED');

ALTER TABLE "guidance_submissions" ADD CONSTRAINT "guidance_submissions_target"
  CHECK (("kind" = 'BASELINE' AND "challengeId" IS NOT NULL) OR ("kind" = 'MILESTONE' AND "milestoneId" IS NOT NULL));
ALTER TABLE "guidance_submissions" ADD CONSTRAINT "guidance_submissions_attempt_positive" CHECK ("attempt" >= 1);
ALTER TABLE "guidance_submissions" ADD CONSTRAINT "guidance_submissions_evidence_array"
  CHECK (jsonb_typeof("evidence") = 'array' AND jsonb_array_length("evidence") >= 1);

ALTER TABLE "guidance_reviews" ADD CONSTRAINT "guidance_reviews_score_range"
  CHECK ("scorePercent" IS NULL OR "scorePercent" BETWEEN 0 AND 100);
ALTER TABLE "guidance_reviews" ADD CONSTRAINT "guidance_reviews_assessed_level"
  CHECK ("decision" <> 'ASSESSED' OR "startLevelKey" IS NOT NULL);

ALTER TABLE "guidance_plans" ADD CONSTRAINT "guidance_plans_version_positive" CHECK ("version" >= 1);
ALTER TABLE "guidance_plans" ADD CONSTRAINT "guidance_plans_approved_at"
  CHECK ("status" NOT IN ('ACTIVE', 'SUPERSEDED') OR "approvedAt" IS NOT NULL);
ALTER TABLE "guidance_plan_items" ADD CONSTRAINT "guidance_plan_items_hours" CHECK ("estimatedHours" >= 1);

-- الدليل ثابت بعد الإرسال (AC-06): لا يتغيّر إلا حالة المراجعة.
CREATE FUNCTION guidance_submissions_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."evidence" IS DISTINCT FROM OLD."evidence"
     OR NEW."note" IS DISTINCT FROM OLD."note"
     OR NEW."enrollmentId" IS DISTINCT FROM OLD."enrollmentId"
     OR NEW."kind" IS DISTINCT FROM OLD."kind"
     OR NEW."challengeId" IS DISTINCT FROM OLD."challengeId"
     OR NEW."milestoneId" IS DISTINCT FROM OLD."milestoneId"
     OR NEW."attempt" IS DISTINCT FROM OLD."attempt"
     OR NEW."submittedById" IS DISTINCT FROM OLD."submittedById"
     OR NEW."submittedAt" IS DISTINCT FROM OLD."submittedAt" THEN
    RAISE EXCEPTION 'guidance submission % is immutable after submit', OLD."id" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "guidance_submissions_immutable" BEFORE UPDATE ON "guidance_submissions"
  FOR EACH ROW EXECUTE FUNCTION guidance_submissions_immutable();

-- بنود الخطة تُحرَّر والخطة مسودة وحدها: المقترحة رآها الطالب، والمعتمدة عقد قائم.
CREATE FUNCTION guidance_plan_items_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE plan_status text;
BEGIN
  SELECT status::text INTO plan_status FROM guidance_plans WHERE id = COALESCE(NEW."planId", OLD."planId");
  IF plan_status IS DISTINCT FROM 'DRAFT' THEN
    RAISE EXCEPTION 'guidance plan items are frozen outside DRAFT' USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER "guidance_plan_items_frozen" BEFORE INSERT OR UPDATE OR DELETE ON "guidance_plan_items"
  FOR EACH ROW EXECUTE FUNCTION guidance_plan_items_frozen();
