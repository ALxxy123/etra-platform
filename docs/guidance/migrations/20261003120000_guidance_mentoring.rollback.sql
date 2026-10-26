-- تراجع هجرة 20261003120000_guidance_mentoring («إرشاد إترا» — المرشدون والتعيين).
--
-- الأثر: يحذف ملفات مرشدي الإرشاد ومساراتهم وكل تاريخ التعيينات. حسابات المستخدمين
-- وملفات مرشدي المعسكرات لا تُمسّ. خذ نسخة قبل التنفيذ:
--   pg_dump --data-only --table='guidance_mentor*' ... > guidance-mentoring-backup.sql
--
-- ⚠️ لا تُنفَّذ على الإنتاج بعد تعيين مرشد لطالب حقيقي.
-- الترتيب: تُتراجع **قبل** 20261003090000_guidance_domain_pricing وما قبلها.
-- الأقفال: إسقاط المفاتيح نحو "users" و"guidance_tracks" و"guidance_enrollments" قصير.
--
-- بعد التنفيذ:
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261003120000_guidance_mentoring';

BEGIN;

DROP TABLE IF EXISTS "guidance_mentor_assignments";
DROP TABLE IF EXISTS "guidance_mentor_tracks";
DROP TABLE IF EXISTS "guidance_mentors";

DROP TYPE IF EXISTS "GuidanceAssignmentStatus";
DROP TYPE IF EXISTS "GuidanceMentorStatus";

COMMIT;
