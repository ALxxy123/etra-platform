-- تراجع هجرة 20260930090000_guidance_catalog («إرشاد إترا» — الكتالوج).
--
-- الأثر: يحذف جداول الكتالوج وسجلّ تدقيق الإرشاد وأنواعها فقط. لا يمسّ أي جدول
-- قائم قبل الهجرة. **يُفقد كل محتوى الإرشاد المُدخل** — خذ نسخة قبل التنفيذ:
--   pg_dump --data-only --table='guidance_*' ... > guidance-catalog-backup.sql
--
-- التوقيت: فوري على جداول صغيرة (لا بيانات إنتاج قبل تفعيل المفتاح).
-- الأقفال: إسقاط المفاتيح الأجنبية نحو "users" يأخذ قفلاً قصيراً على "users".
--
-- بعد التنفيذ احذف صفّ الهجرة من سجلّ Prisma كي لا يعدّها مطبَّقة:
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20260930090000_guidance_catalog';
--
-- لا يحتاج الكود المنشور على main هذا التراجع: الإرشاد خلف مفتاح إيقاف مطفأ،
-- ولا مسار خارج وحدة الإرشاد يقرأ هذه الجداول.

BEGIN;

DROP TABLE IF EXISTS "guidance_challenges";
DROP TABLE IF EXISTS "guidance_milestone_skills";
DROP TABLE IF EXISTS "guidance_milestones";
DROP TABLE IF EXISTS "guidance_rubric_criteria";
DROP TABLE IF EXISTS "guidance_rubrics";
DROP TABLE IF EXISTS "guidance_skill_prerequisites";
DROP TABLE IF EXISTS "guidance_track_skills";
DROP TABLE IF EXISTS "guidance_track_levels";
DROP TABLE IF EXISTS "guidance_track_versions";
DROP TABLE IF EXISTS "guidance_skills";
DROP TABLE IF EXISTS "guidance_tracks";
DROP TABLE IF EXISTS "guidance_audits";

DROP TYPE IF EXISTS "GuidanceEvidenceType";
DROP TYPE IF EXISTS "GuidanceTrackFamily";
DROP TYPE IF EXISTS "GuidanceContentStatus";

COMMIT;
