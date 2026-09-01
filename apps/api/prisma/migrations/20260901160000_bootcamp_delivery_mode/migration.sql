/*
  نوع تسليم المعسكر (مباشر / مسجّل) وعلامة «قريباً».

  عمودان بقيمتين افتراضيتين لا جدول جديد: كل معسكر قائم كان مباشراً ومفتوحاً
  للبيع، فالافتراضيان `LIVE` و`false` يصفانه وصفاً صحيحاً بلا خطوة تعبئة.

  ⚠️ كُتبت يدوياً لا بمولّد Prisma: المولّد يصرّ على إقحام
  `ALTER TABLE "mentor_applications" ALTER COLUMN "id" DROP DEFAULT` من
  انحرافٍ قائم لا علاقة له بهذا التغيير (انظر 20260901120000).
*/

CREATE TYPE "BootcampDelivery" AS ENUM ('LIVE', 'RECORDED');

ALTER TABLE "courses"
  ADD COLUMN "deliveryMode" "BootcampDelivery" NOT NULL DEFAULT 'LIVE',
  ADD COLUMN "comingSoon" BOOLEAN NOT NULL DEFAULT false;

-- الدورة العادية لا نوع تسليم لها ولا «قريباً»: الحقلان يُقرآن في مسارات
-- المعسكر وحدها، فقيمة مخالفة على دورة تبقى غير مرئية إلى أن تتحوّل الدورة
-- معسكراً يوماً ما فتظهر فجأة. القاعدة تمنعها الآن لا لاحقاً — على نمط
-- courses_dates_ordered و courses_seats_positive.
ALTER TABLE "courses" ADD CONSTRAINT "courses_delivery_bootcamp_only"
  CHECK (
    "kind" = 'BOOTCAMP'
    OR ("deliveryMode" = 'LIVE' AND "comingSoon" = false)
  );
