-- تراجع هجرة 20261010090000_guidance_evidence_files («إرشاد إترا» — ملفات الأدلة المرفوعة).
--
-- الأثر: يحذف ملفات الأدلة المرفوعة كلها. التسليمات التي تشير إليها تبقى بلقطة اسم الملف وبصمته
-- لكن الملف نفسه يضيع. خذ نسخة قبل التنفيذ:
--   pg_dump --data-only --table='guidance_evidence_files' ... > guidance-evidence-files-backup.sql
--
-- ⚠️ لا تُنفَّذ على الإنتاج بعد أي تسليم بملف: الملف دليل قُيّم عليه الطالب.
-- الترتيب: تُتراجع **قبل** 20261009090000_guidance_risk_flags وما قبلها.
--
-- بعد التنفيذ:
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261010090000_guidance_evidence_files';

BEGIN;

DROP TABLE IF EXISTS "guidance_evidence_files";
DROP FUNCTION IF EXISTS guidance_evidence_files_frozen();

COMMIT;
