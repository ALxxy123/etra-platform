-- تراجع هجرتَي 20261006090100_guidance_projects و20261006090000_guidance_project_kinds
-- («إرشاد إترا» — المشروع النهائي والدفاع).
--
-- الأثر: يحذف المشاريع وتسليماتها ومراجعاتها واعتراضاتها، ويعيد قيد هدف التسليم ودالة
-- ثبات الدليل إلى صيغتهما السابقة. تسليمات التحدي الأساسي والمراحل تبقى. خذ نسخة قبل التنفيذ:
--   pg_dump --data-only --table='guidance_projects' --table='guidance_submissions' \
--     --table='guidance_reviews' --table='guidance_review_appeals' ... > guidance-projects-backup.sql
--
-- ⚠️ لا تُنفَّذ على الإنتاج بعد أي مشروع حقيقي: المشروع شرط التخرج والشهادة.
-- قيمتا النوع 'PROJECT_DESIGN' و'PROJECT' تبقيان في "GuidanceSubmissionKind": PostgreSQL لا
-- يحذف قيمة من enum، وبقاؤهما بلا صفوف تستعملهما لا أثر له على الكود السابق.
-- الترتيب: تُتراجع **قبل** 20261005090000_guidance_progress وما قبلها.
--
-- بعد التنفيذ:
--   DELETE FROM "_prisma_migrations"
--   WHERE "migration_name" IN ('20261006090100_guidance_projects', '20261006090000_guidance_project_kinds');

BEGIN;

-- ما يتبع تسليمات المشروع أولاً، ثم التسليمات نفسها (مُشغّل الثبات يعمل على UPDATE لا DELETE).
DELETE FROM "guidance_review_appeals" WHERE "reviewId" IN (
  SELECT r.id FROM "guidance_reviews" r JOIN "guidance_submissions" s ON s.id = r."submissionId" WHERE s."projectId" IS NOT NULL
);
DELETE FROM "guidance_reviews" WHERE "submissionId" IN (SELECT id FROM "guidance_submissions" WHERE "projectId" IS NOT NULL);
DELETE FROM "guidance_submissions" WHERE "projectId" IS NOT NULL;

DROP INDEX IF EXISTS "guidance_submissions_project_attempt";
ALTER TABLE "guidance_submissions" DROP CONSTRAINT IF EXISTS "guidance_submissions_target_v2";
ALTER TABLE "guidance_submissions" DROP COLUMN IF EXISTS "projectId";
ALTER TABLE "guidance_submissions" ADD CONSTRAINT "guidance_submissions_target"
  CHECK (("kind" = 'BASELINE' AND "challengeId" IS NOT NULL) OR ("kind" = 'MILESTONE' AND "milestoneId" IS NOT NULL));

CREATE OR REPLACE FUNCTION guidance_submissions_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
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

DROP TABLE IF EXISTS "guidance_projects";
DROP TYPE IF EXISTS "GuidanceProjectStatus";

COMMIT;
