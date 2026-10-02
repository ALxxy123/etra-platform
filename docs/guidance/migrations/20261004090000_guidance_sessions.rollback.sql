-- تراجع هجرة 20261004090000_guidance_sessions («إرشاد إترا» — مواعيد المرشد وجلسات الباقة).
--
-- الأثر: يحذف مواعيد المرشدين وكل الجلسات وملخّصاتها. قيود الدفتر (RESERVE/CONSUME/
-- RELEASE) تبقى في guidance_credit_ledger، لكن يضيع ربطها بالجلسة. خذ نسخة قبل التنفيذ:
--   pg_dump --data-only --table='guidance_mentor_slots' --table='guidance_sessions' ... > guidance-sessions-backup.sql
--
-- ⚠️ لا تُنفَّذ على الإنتاج بعد أي جلسة حقيقية: الرصيد المحجوز لجلسة مفتوحة يبقى محجوزاً.
-- الترتيب: تُتراجع **قبل** 20261003120000_guidance_mentoring وما قبلها.
-- الأقفال: إسقاط المفاتيح نحو "users" و"guidance_*" قصير.
--
-- بعد التنفيذ:
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261004090000_guidance_sessions';

BEGIN;

DROP TABLE IF EXISTS "guidance_sessions";
DROP TABLE IF EXISTS "guidance_mentor_slots";

DROP TYPE IF EXISTS "GuidanceSessionStatus";
DROP TYPE IF EXISTS "GuidanceSessionPurpose";

COMMIT;
