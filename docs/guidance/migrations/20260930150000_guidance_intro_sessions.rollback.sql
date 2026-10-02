-- تراجع هجرة 20260930150000_guidance_intro_sessions («إرشاد إترا» — الجلسة التعريفية المجانية).
--
-- الأثر: يحذف مواعيد الجلسات التعريفية وحجوزاتها ونتائجها. خذ نسخة قبل التنفيذ:
--   pg_dump --data-only --table='guidance_intro_*' ... > guidance-intro-backup.sql
--
-- الترتيب: تُتراجع **قبل** 20260930120000_guidance_assessment و20260930090000_guidance_catalog.
-- الأقفال: إسقاط المفاتيح الأجنبية نحو "users" يأخذ قفلاً قصيراً عليه.
--
-- بعد التنفيذ:
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20260930150000_guidance_intro_sessions';

BEGIN;

DROP TABLE IF EXISTS "guidance_intro_bookings";
DROP TABLE IF EXISTS "guidance_intro_slots";

DROP TYPE IF EXISTS "GuidanceIntroOutcome";
DROP TYPE IF EXISTS "GuidanceIntroStatus";

COMMIT;
