-- مواءمة قيود المال في القاعدة مع مسار الشراء الفعلي (2026-09-14).
--
-- ### لماذا مرّ العيبان
-- اختبارات e2e كانت تبني المخطط بـ`prisma db push`، الذي يبني من
-- `schema.prisma` وحده ولا يعرف قيود CHECK المكتوبة يدوياً في الهجرات. فكان
-- الكود يُختبر على قاعدة بلا قيود بينما الإنتاج يرفضه. صارت e2e تبني المخطط
-- بهذه الهجرات نفسها، وهي من كشف العيب الثاني.

-- ═══ ١) الفاتورة: المجموع الفرعي هو سعر القائمة **قبل** الخصم ═══
--
-- هجرة `20260804000000_drop_vat_from_invoices` أضافت
-- `invoices_subtotal_matches_total` (subtotal = total) يوم كان الخصم لا يُفصل
-- في الفاتورة. ثم صار `InvoicesService` (2026-08-31) يكتب سعر القائمة في
-- `subtotal` والخصم في `discountAmount` كما يصفه `schema.prisma` — فرفض القيدُ
-- **كل فاتورة عليها كوبون أو خصم طالب** (Postgres 23514)، وبقيت دفعات مدفوعة
-- بلا فاتورة ولا إيصال. الثابتة الصحيحة: المجموع الفرعي ناقص الخصم = المدفوع.

ALTER TABLE "invoices"
  DROP CONSTRAINT IF EXISTS "invoices_subtotal_matches_total";

-- فواتير خصمٍ صدرت قبل هذا الإصلاح (إن وُجدت) كُتب مجموعها الفرعي مساوياً
-- للإجمالي — إما بالقيد القديم أو بتصفير هجرة 2026-08-04. تُصحَّح إلى سعر
-- القائمة ليتّسق سطر الخصم الذي يراه العميل. الإجمالي والرقم لا يُمسّان.
UPDATE "invoices"
  SET "subtotal" = "total" + "discountAmount"
  WHERE "discountAmount" > 0
    AND round("subtotal", 2) = round("total", 2);

ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_discount_non_negative"
    CHECK ("discountAmount" >= 0),
  ADD CONSTRAINT "invoices_subtotal_minus_discount_matches_total"
    CHECK (round("subtotal" - "discountAmount", 2) = round("total", 2));

-- الدفعات العالقة بلا فاتورة لا تُمسّ هنا عمداً: الدفعة التي رفض القيدُ
-- فاتورتها بقيت `settlementPending = true`، فتُصدر مُهمّة
-- `payment-reconciliation` (كل دقيقة) فاتورتها وإيصالها تلقائياً بعد هذه الهجرة.
-- ولا نُعيد دفعاتٍ أقدم إلى الطابور: إعادة التسوية تمرّ بـ«منح الوصول» لكل دفعة
-- بلا `accessGrantedAt`، ودفعةٌ على معسكر حُذف ترمي «المعسكر غير موجود» فتعلق
-- في حلقة إعادة محاولة وتنبيهات للأدمن كل دقيقة.

-- ═══ ٢) الدفعة: المبلغ صفر مشروع ═══
--
-- `payments_amount_positive` (amount > 0) من هجرة 2026-07-25 سبق الكوبونات.
-- كوبون ١٠٠٪ يُنتج دفعة بمبلغ صفر تُسوّى محلياً بلا بوابة (مسار مقصود ومُختبَر)،
-- فكان الشراء به يردّ 500 في الإنتاج. السالب وحده هو المستحيل.

ALTER TABLE "payments"
  DROP CONSTRAINT IF EXISTS "payments_amount_positive";

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_non_negative" CHECK ("amount" >= 0);
