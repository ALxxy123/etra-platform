/*
  مميزات المعسكر: قائمة نصوص يكتبها الأدمن وتُعرض للزائر.

  `TEXT[]` لا جدول: كل ميزة سطر معروض لا كيان له حياة مستقلّة — بلا ترتيب
  يُعدَّل، ولا إشارات، ولا علاقات. المصفوفة تحفظ الترتيب الذي كتبه الأدمن
  وهو الترتيب الذي يُعرض.

  ⚠️ كُتبت يدوياً لا بمولّد Prisma: المولّد يصرّ على إقحام
  `ALTER TABLE "mentor_applications" ALTER COLUMN "id" DROP DEFAULT` من
  انحرافٍ قائم لا علاقة له بهذا التغيير (انظر 20260901120000).
*/

ALTER TABLE "courses" ADD COLUMN "features" TEXT[] NOT NULL DEFAULT '{}';

-- الدورة العادية لا مميزات لها: الحقل يُقرأ في مسارات المعسكر وحدها،
-- وقيمة على دورة تبقى غير مرئية إلى أن تتحوّل الدورة معسكراً. القاعدة
-- تمنعها الآن — على نمط courses_delivery_bootcamp_only.
ALTER TABLE "courses" ADD CONSTRAINT "courses_features_bootcamp_only"
  CHECK ("kind" = 'BOOTCAMP' OR cardinality("features") = 0);
