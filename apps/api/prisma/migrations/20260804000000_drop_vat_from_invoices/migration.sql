-- إترا معفاة من ضريبة القيمة المضافة، فالفاتورة تجارية لا ضريبية.
--
-- ⚠️ الأعمدة المحذوفة تحمل بيانات: الفواتير الصادرة قبل اليوم حُسبت بنسبة
-- ١٥٪ افتراضية وسجّلت مبلغ ضريبة لم يُحصَّل فعلاً — أي أن قيمها خاطئة لا
-- ناقصة، وحذفها يصحّح السجل لا يُتلفه.
--
-- الاسترجاع عند التسجيل في الضريبة لاحقاً: تُضاف الأعمدة والقيود من جديد
-- ويُعاد توليد الرمز — بنية الفوترة وترقيمها لم تتغيّر.

-- ١) القيود المرتبطة بالضريبة تُحذف أولاً.
--    `invoices_total_matches_sum` يفرض `subtotal + vatAmount = total`، فتصحيح
--    `subtotal` قبل حذفه يفشل حتماً ما دام `vatAmount` يحمل قيمته القديمة.
ALTER TABLE "invoices"
  DROP CONSTRAINT IF EXISTS "invoices_total_matches_sum",
  DROP CONSTRAINT IF EXISTS "invoices_vat_amount_non_negative",
  DROP CONSTRAINT IF EXISTS "invoices_vat_rate_range";

-- ٢) الأعمدة.
ALTER TABLE "invoices"
  DROP COLUMN IF EXISTS "sellerVatNumber",
  DROP COLUMN IF EXISTS "vatRate",
  DROP COLUMN IF EXISTS "vatAmount",
  DROP COLUMN IF EXISTS "qrBase64";

-- ٣) `subtotal` كان يحمل المبلغ **بعد** طرح الضريبة الوهمية. بلا ضريبة صار
--    يساوي الإجمالي المدفوع.
UPDATE "invoices" SET "subtotal" = "total" WHERE "subtotal" <> "total";

-- ٤) قيد بديل يحرس ما بقي: الفاتورة لا تُعدَّل بعد الإصدار.
ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_subtotal_matches_total"
    CHECK (round("subtotal", 2) = round("total", 2));

-- ٥) مفاتيح الإعدادات المخزَّنة في القاعدة: الرقم الضريبي والنسبة لم يعودا
--    ضمن الكتالوج، واسم البائع انتقل إلى مجموعة «الفاتورة».
UPDATE "settings"
  SET "key" = 'invoice.sellerName', "group" = 'invoice'
  WHERE "key" = 'zatca.sellerName';
DELETE FROM "settings" WHERE "key" IN ('zatca.vatNumber', 'zatca.vatRate');
