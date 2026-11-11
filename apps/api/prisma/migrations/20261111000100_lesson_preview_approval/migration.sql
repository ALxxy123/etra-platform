-- موافقة الأدمن على «الدرس التجريبي المجاني» الذي يعلّمه المرشد. إضافة فقط:
-- عمود واحد قابل للفراغ. فارغ = بانتظار الموافقة فلا يُفتح الدرس للعموم.
ALTER TABLE "lessons" ADD COLUMN "previewApprovedAt" TIMESTAMP(3);

-- ما كان معلَّماً قبل هذه الهجرة كان مفتوحاً فعلاً بالقاعدة القديمة؛ يبقى مفتوحاً.
UPDATE "lessons" SET "previewApprovedAt" = CURRENT_TIMESTAMP WHERE "isPreview" = true;
