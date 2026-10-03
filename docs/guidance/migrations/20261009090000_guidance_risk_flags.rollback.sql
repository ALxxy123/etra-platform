-- تراجع هجرة 20261009090000_guidance_risk_flags («إرشاد إترا» — تنبيهات التعثّر والتدخّل).
--
-- الأثر: يحذف تنبيهات التعثّر وتوثيق التدخّلات. لا يمسّ الاشتراكات ولا المراحل. خذ نسخة قبل التنفيذ:
--   pg_dump --data-only --table='guidance_risk_flags' ... > guidance-risk-flags-backup.sql
--
-- ⚠️ لا تُنفَّذ على الإنتاج بعد أي تدخّل موثّق: السجل هو ما فعله الفريق مع الطالب ولماذا.
-- الترتيب: تُتراجع **قبل** 20261008090000_guidance_inquiries وما قبلها.
--
-- بعد التنفيذ:
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261009090000_guidance_risk_flags';

BEGIN;

DROP TABLE IF EXISTS "guidance_risk_flags";
DROP TYPE IF EXISTS "GuidanceRiskIntervention";
DROP TYPE IF EXISTS "GuidanceRiskStatus";
DROP TYPE IF EXISTS "GuidanceRiskSeverity";
DROP TYPE IF EXISTS "GuidanceRiskType";

COMMIT;
