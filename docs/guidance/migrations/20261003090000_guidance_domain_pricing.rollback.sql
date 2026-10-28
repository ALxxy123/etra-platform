-- تراجع هجرة 20261003090000_guidance_domain_pricing («إرشاد إترا» — التسعير حسب المجال).
--
-- الأثر: تضيع أسعار المجالات في إصدارات الباقات، والمبلغ المستحق المسجّل على
-- الاشتراكات (يبقى المبلغ نفسه في guidance_enrollment_payments وفي payments).
-- خذ نسخة قبل التنفيذ:
--   pg_dump --data-only --table='guidance_package_versions' --table='guidance_enrollments' ... > guidance-pricing-backup.sql
--
-- ⚠️ لا تُنفَّذ على الإنتاج بعد أي بيع حقيقي.
-- الترتيب: تُتراجع **قبل** 20261002090000_guidance_packages.
-- الأقفال: ALTER TABLE على جدولي إرشاد فقط.
--
-- بعد التنفيذ:
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261003090000_guidance_domain_pricing';

BEGIN;

ALTER TABLE "guidance_package_versions" DROP CONSTRAINT IF EXISTS "guidance_package_versions_domain_prices_array";
ALTER TABLE "guidance_package_versions" DROP COLUMN IF EXISTS "domainPrices";
ALTER TABLE "guidance_enrollments" DROP CONSTRAINT IF EXISTS "guidance_enrollments_price_min";
ALTER TABLE "guidance_enrollments" DROP COLUMN IF EXISTS "price";

COMMIT;
