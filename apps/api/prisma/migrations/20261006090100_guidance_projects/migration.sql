-- «إرشاد إترا» — المشروع النهائي والدفاع (§20).
-- إضافية: جدول المشروع ونوع حالاته، وعمود اختياري projectId على guidance_submissions.
-- قيد هدف التسليم يُستبدل بنسخة أوسع (تقبل نوعَي المشروع)، ودالة ثبات الدليل تشمل العمود
-- الجديد. قيم النوع الجديدة أُضيفت في 20261006090000_guidance_project_kinds (لا تُستعمل قيمة
-- enum في المعاملة التي أضافتها). لا مساس بجداول المنصة.
-- التراجع: docs/guidance/migrations/20261006090100_guidance_projects.rollback.sql

-- CreateEnum
CREATE TYPE "GuidanceProjectStatus" AS ENUM ('ASSIGNED', 'DESIGN_REVIEW', 'DESIGN_CHANGES', 'BUILDING', 'REVIEW', 'CHANGES_REQUESTED', 'DEFENSE', 'PASSED');

-- AlterTable
ALTER TABLE "guidance_submissions" ADD COLUMN     "projectId" UUID;

-- CreateTable
CREATE TABLE "guidance_projects" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "brief" TEXT NOT NULL,
    "deliverables" TEXT NOT NULL,
    "rubricId" UUID NOT NULL,
    "evidenceTypes" "GuidanceEvidenceType"[],
    "requiresDesign" BOOLEAN NOT NULL DEFAULT false,
    "requiresDefense" BOOLEAN NOT NULL DEFAULT false,
    "status" "GuidanceProjectStatus" NOT NULL DEFAULT 'ASSIGNED',
    "dueAt" TIMESTAMP(3),
    "assignedById" UUID NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "defenseSessionId" UUID,
    "defenseNotes" TEXT,
    "defenseAt" TIMESTAMP(3),
    "defenseById" UUID,
    "passedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_projects_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "guidance_projects_enrollmentId_key" ON "guidance_projects"("enrollmentId");

-- CreateIndex
CREATE INDEX "guidance_projects_status_idx" ON "guidance_projects"("status");

-- AddForeignKey
ALTER TABLE "guidance_submissions" ADD CONSTRAINT "guidance_submissions_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "guidance_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_projects" ADD CONSTRAINT "guidance_projects_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_projects" ADD CONSTRAINT "guidance_projects_rubricId_fkey" FOREIGN KEY ("rubricId") REFERENCES "guidance_rubrics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_projects" ADD CONSTRAINT "guidance_projects_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_projects" ADD CONSTRAINT "guidance_projects_defenseById_fkey" FOREIGN KEY ("defenseById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_projects" ADD CONSTRAINT "guidance_projects_defenseSessionId_fkey" FOREIGN KEY ("defenseSessionId") REFERENCES "guidance_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ───── مكتوب يدوياً: ما لا يعبّر عنه Prisma ─────

-- هدف التسليم بحسب نوعه: القيد القديم لا يعرف نوعَي المشروع فيُستبدل بنسخة تشملهما.
ALTER TABLE "guidance_submissions" DROP CONSTRAINT "guidance_submissions_target";
ALTER TABLE "guidance_submissions" ADD CONSTRAINT "guidance_submissions_target_v2"
  CHECK (
    ("kind" = 'BASELINE' AND "challengeId" IS NOT NULL AND "projectId" IS NULL)
    OR ("kind" = 'MILESTONE' AND "milestoneId" IS NOT NULL AND "projectId" IS NULL)
    OR ("kind" IN ('PROJECT_DESIGN', 'PROJECT') AND "projectId" IS NOT NULL AND "challengeId" IS NULL AND "milestoneId" IS NULL)
  );

-- محاولة فريدة لكل نوع من تسليمَي المشروع.
CREATE UNIQUE INDEX "guidance_submissions_project_attempt" ON "guidance_submissions"("projectId", "kind", "attempt")
  WHERE "kind" IN ('PROJECT_DESIGN', 'PROJECT');

-- الدليل ثابت بعد الإرسال (AC-06): الدالة نفسها مع العمود الجديد.
CREATE OR REPLACE FUNCTION guidance_submissions_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."evidence" IS DISTINCT FROM OLD."evidence"
     OR NEW."note" IS DISTINCT FROM OLD."note"
     OR NEW."enrollmentId" IS DISTINCT FROM OLD."enrollmentId"
     OR NEW."kind" IS DISTINCT FROM OLD."kind"
     OR NEW."challengeId" IS DISTINCT FROM OLD."challengeId"
     OR NEW."milestoneId" IS DISTINCT FROM OLD."milestoneId"
     OR NEW."projectId" IS DISTINCT FROM OLD."projectId"
     OR NEW."attempt" IS DISTINCT FROM OLD."attempt"
     OR NEW."submittedById" IS DISTINCT FROM OLD."submittedById"
     OR NEW."submittedAt" IS DISTINCT FROM OLD."submittedAt" THEN
    RAISE EXCEPTION 'guidance submission % is immutable after submit', OLD."id" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

ALTER TABLE "guidance_projects" ADD CONSTRAINT "guidance_projects_passed"
  CHECK (("status" = 'PASSED') = ("passedAt" IS NOT NULL));
-- نتيجة الدفاع تُسجَّل كاملة أو لا تُسجَّل: الجلسة والمراجِع والملاحظات والتاريخ معاً.
ALTER TABLE "guidance_projects" ADD CONSTRAINT "guidance_projects_defense"
  CHECK (
    ("defenseAt" IS NULL AND "defenseById" IS NULL AND "defenseSessionId" IS NULL AND "defenseNotes" IS NULL)
    OR ("defenseAt" IS NOT NULL AND "defenseById" IS NOT NULL AND "defenseSessionId" IS NOT NULL AND "defenseNotes" IS NOT NULL)
  );
-- لا دفاع قبل قبول التنفيذ، ولا «بانتظار الدفاع» في مشروع بلا دفاع.
ALTER TABLE "guidance_projects" ADD CONSTRAINT "guidance_projects_defense_stage"
  CHECK ("status" <> 'DEFENSE' OR ("requiresDefense" AND "acceptedAt" IS NOT NULL));
ALTER TABLE "guidance_projects" ADD CONSTRAINT "guidance_projects_evidence_types"
  CHECK (cardinality("evidenceTypes") >= 1);
