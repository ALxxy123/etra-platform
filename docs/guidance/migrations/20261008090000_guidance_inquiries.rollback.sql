-- تراجع هجرة 20261008090000_guidance_inquiries («إرشاد إترا» — أسئلة الطالب لمرشده ومستوى الخدمة).
--
-- الأثر: يحذف الأسئلة ورسائلها وقياسات مستوى الخدمة. لا يمسّ الاشتراكات ولا المراحل. خذ نسخة قبل التنفيذ:
--   pg_dump --data-only --table='guidance_inquiries' --table='guidance_inquiry_messages' ... \
--     > guidance-inquiries-backup.sql
--
-- ⚠️ لا تُنفَّذ على الإنتاج بعد أي سؤال حقيقي: الرسائل سجلّ ما قيل للطالب، وقياسات الردّ أساس التزام الباقة.
-- الترتيب: تُتراجع **قبل** 20261007090000_guidance_completion وما قبلها.
--
-- بعد التنفيذ:
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261008090000_guidance_inquiries';

BEGIN;

DROP TABLE IF EXISTS "guidance_inquiry_messages";
DROP FUNCTION IF EXISTS guidance_inquiry_messages_append_only();
DROP TABLE IF EXISTS "guidance_inquiries";
DROP TYPE IF EXISTS "GuidanceInquiryMessageKind";
DROP TYPE IF EXISTS "GuidanceInquiryStatus";

COMMIT;
