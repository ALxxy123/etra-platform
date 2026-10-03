-- تراجع هجرة 20261005090000_guidance_progress («إرشاد إترا» — تقدّم المراحل والأدلة والاعتراض).
--
-- الأثر: يحذف حالات المراحل وسجلّ انتقالاتها وأدلة المهارات والاعتراضات، وموعد إعادة
-- التسليم من المراجعات. التسليمات والمراجعات والخطط نفسها تبقى. خذ نسخة قبل التنفيذ:
--   pg_dump --data-only --table='guidance_milestone_progress' --table='guidance_progress_events' \
--     --table='guidance_skill_evidence' --table='guidance_review_appeals' ... > guidance-progress-backup.sql
--
-- ⚠️ لا تُنفَّذ على الإنتاج بعد أي مراجعة حقيقية: أدلة المهارات أساس التقارير والشهادة.
-- الترتيب: تُتراجع **قبل** 20261004120000_guidance_journey وما قبلها.
--
-- بعد التنفيذ:
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261005090000_guidance_progress';

BEGIN;

DROP TABLE IF EXISTS "guidance_review_appeals";
DROP TABLE IF EXISTS "guidance_skill_evidence";
DROP TABLE IF EXISTS "guidance_progress_events";
DROP TABLE IF EXISTS "guidance_milestone_progress";

DROP FUNCTION IF EXISTS guidance_progress_events_append_only();

ALTER TABLE "guidance_reviews" DROP COLUMN IF EXISTS "dueAt";

DROP TYPE IF EXISTS "GuidanceAppealStatus";
DROP TYPE IF EXISTS "GuidanceMilestoneStatus";

COMMIT;
