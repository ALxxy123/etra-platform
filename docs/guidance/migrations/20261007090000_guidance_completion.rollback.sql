-- تراجع هجرة 20261007090000_guidance_completion («إرشاد إترا» — التقييم الختامي وشهادة الإتمام).
--
-- الأثر: يحذف التقييمات الختامية والشهادات وتسلسل أرقامها. الاشتراكات المكتملة تبقى بحالتها
-- COMPLETED بلا شهادة. خذ نسخة قبل التنفيذ:
--   pg_dump --data-only --table='guidance_final_assessments' --table='guidance_certificates' ... \
--     > guidance-completion-backup.sql
--
-- ⚠️ لا تُنفَّذ على الإنتاج بعد إصدار أي شهادة: أرقام الشهادات ورموز تحققها معرّفات تاريخية
-- لا تُحرَّر (§2.3 من الخطة) — حذفها يكسر روابط تحقق بيد أصحابها، وإعادة إنشاء التسلسل تعيد أرقاماً سبق إصدارها.
-- الترتيب: تُتراجع **قبل** 20261006090100_guidance_projects وما قبلها.
--
-- بعد التنفيذ:
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261007090000_guidance_completion';

BEGIN;

DROP TABLE IF EXISTS "guidance_certificates";
DROP FUNCTION IF EXISTS guidance_certificates_identity();
DROP SEQUENCE IF EXISTS "guidance_certificate_number_seq";
DROP TABLE IF EXISTS "guidance_final_assessments";
DROP TYPE IF EXISTS "GuidanceCertificateKind";

COMMIT;
