-- تراجع هجرة 20261004120000_guidance_journey («إرشاد إترا» — التسليمات والمراجعة والخطة).
--
-- الأثر: يحذف تسليمات الطلاب وأدلتها ومراجعاتها وخططهم المعتمدة وتاريخها. تواريخ بدء
-- الاشتراكات ونهاياتها تبقى في guidance_enrollments. خذ نسخة قبل التنفيذ:
--   pg_dump --data-only --table='guidance_submissions' --table='guidance_reviews' \
--     --table='guidance_plans' --table='guidance_plan_items' ... > guidance-journey-backup.sql
--
-- ⚠️ لا تُنفَّذ على الإنتاج بعد أي تسليم حقيقي: الأدلة سجلّ لا يُستعاد.
-- الترتيب: تُتراجع **قبل** 20261004090000_guidance_sessions وما قبلها.
--
-- بعد التنفيذ:
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261004120000_guidance_journey';

BEGIN;

DROP TABLE IF EXISTS "guidance_plan_items";
DROP TABLE IF EXISTS "guidance_plans";
DROP TABLE IF EXISTS "guidance_reviews";
DROP TABLE IF EXISTS "guidance_submissions";

DROP FUNCTION IF EXISTS guidance_plan_items_frozen();
DROP FUNCTION IF EXISTS guidance_submissions_immutable();

DROP TYPE IF EXISTS "GuidancePlanStatus";
DROP TYPE IF EXISTS "GuidanceReviewDecision";
DROP TYPE IF EXISTS "GuidanceSubmissionStatus";
DROP TYPE IF EXISTS "GuidanceSubmissionKind";

COMMIT;
