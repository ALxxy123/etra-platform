-- «إرشاد إترا» — تسعير الباقة حسب مجال المسار، والمبلغ المستحق على الاشتراك.
-- إضافية: عمودان على جداول إرشاد (لا مساس بجداول المنصة). القيمة الافتراضية
-- '[]' تُبقي كل إصدار قائم على سعره الأساسي، والاشتراك القائم بلا مبلغ يُقرأ
-- من إصداره.
-- التراجع: docs/guidance/migrations/20261003090000_guidance_domain_pricing.rollback.sql

-- AlterTable
ALTER TABLE "guidance_enrollments" ADD COLUMN     "price" DECIMAL(10,2);

-- AlterTable
ALTER TABLE "guidance_package_versions" ADD COLUMN     "domainPrices" JSONB NOT NULL DEFAULT '[]';

-- ───── مكتوب يدوياً: ما لا يعبّر عنه Prisma ─────

-- المبلغ المستحق ريال على الأقل (حدّ البوابة) متى سُجّل.
ALTER TABLE "guidance_enrollments" ADD CONSTRAINT "guidance_enrollments_price_min"
  CHECK ("price" IS NULL OR "price" >= 1);

-- أسعار المجالات مصفوفة دائماً (التحقق التفصيلي في مخطط zod عند الحفظ).
ALTER TABLE "guidance_package_versions" ADD CONSTRAINT "guidance_package_versions_domain_prices_array"
  CHECK (jsonb_typeof("domainPrices") = 'array');
