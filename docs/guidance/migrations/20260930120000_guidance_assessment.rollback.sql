-- تراجع هجرة 20260930120000_guidance_assessment («إرشاد إترا» — التقييم والتقرير المجاني).
--
-- الأثر: يحذف بنك الأسئلة ومحاولات التقييم وإجاباتها ونتائجها، وعمود
-- requirements من guidance_track_versions. **تُفقد تقارير الطلاب المجانية** — خذ نسخة:
--   pg_dump --data-only --table='guidance_questions' --table='guidance_assessment_*' ... > guidance-assessment-backup.sql
--
-- الترتيب: هذه الهجرة تُتراجع **قبل** تراجع 20260930090000_guidance_catalog.
-- الأقفال: إسقاط المفاتيح الأجنبية نحو "users" يأخذ قفلاً قصيراً عليه.
--
-- بعد التنفيذ:
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20260930120000_guidance_assessment';

BEGIN;

DROP TABLE IF EXISTS "guidance_assessment_results";
DROP TABLE IF EXISTS "guidance_assessment_answers";
DROP TABLE IF EXISTS "guidance_assessment_attempts";
DROP TABLE IF EXISTS "guidance_questions";

ALTER TABLE "guidance_track_versions" DROP COLUMN IF EXISTS "requirements";

DROP TYPE IF EXISTS "GuidanceAttemptStage";
DROP TYPE IF EXISTS "GuidanceAttemptStatus";
DROP TYPE IF EXISTS "GuidanceQuestionKind";

COMMIT;
