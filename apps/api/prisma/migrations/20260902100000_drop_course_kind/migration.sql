/*
  حذف نوع المنتج «دورة» — المنصّة تبيع معسكرات وإرشاداً فقط.

  الجدول `courses` وأعمدته وأسماؤه تبقى كما هي عمداً: هو العمود الفقري
  المشترك الذي بُني عليه المعسكر (الدفع والاسترداد والكوبونات والتسجيل
  والشهادات والمحادثات)، وإعادة تسميته تمسّ كل هجرة سابقة وكل صفّ دفع
  وشهادة مقابل صفر مكسب سلوكي. المحذوف هو **القيمة** `COURSE` لا الجدول.

  ترحيل البيانات: كل دورة قائمة تصير معسكراً مسجّلاً (`RECORDED`) لا
  مباشراً. الوصف مطابق تماماً لما كانت عليه — «محتوى جاهز يبدأه المشتري فور
  الشراء، والتواريخ اختيارية». وضعها `LIVE` كان سيَعِد المشتري بجلسات
  مباشرة لا وجود لها.

  ⚠️ كُتبت يدوياً لا بمولّد Prisma (انظر 20260901120000).
*/

-- ١. الدورات القائمة تصير معسكرات مسجّلة.
--
-- العمودان في تحديث واحد: قيد courses_delivery_bootcamp_only يُفحص عند نهاية
-- الجملة لا عند كل عمود، فلا حالة وسيطة مخالفة.
UPDATE "courses"
SET "kind" = 'BOOTCAMP', "deliveryMode" = 'RECORDED'
WHERE "kind" = 'COURSE';

-- ٢. القيدان اللذان يحرسان حقول المعسكر من التسرّب إلى دورة عادية يسقطان:
-- شرطهما `kind = 'BOOTCAMP'` صار صادقاً دائماً، وقيدٌ لا يمنع شيئاً كذبٌ
-- على قارئ المخطط. لا بدّ من إسقاطهما قبل تبديل النوع على أي حال — كلاهما
-- يقارن العمود بقيمة من النوع القديم.
ALTER TABLE "courses" DROP CONSTRAINT "courses_delivery_bootcamp_only";
ALTER TABLE "courses" DROP CONSTRAINT "courses_features_bootcamp_only";

-- ٣. تبديل النوع. Postgres لا يحذف قيمة من enum، فيُبنى نوع جديد ويُنقل
-- إليه العمود ثم يُسقط القديم.
ALTER TABLE "courses" ALTER COLUMN "kind" DROP DEFAULT;

ALTER TYPE "CourseKind" RENAME TO "CourseKind_old";
CREATE TYPE "CourseKind" AS ENUM ('BOOTCAMP');

ALTER TABLE "courses"
  ALTER COLUMN "kind" TYPE "CourseKind" USING ("kind"::text::"CourseKind");

ALTER TABLE "courses" ALTER COLUMN "kind" SET DEFAULT 'BOOTCAMP';

DROP TYPE "CourseKind_old";

-- ٤. شرطا الأوسمة المعتمدان على وجود الدورات.
--
-- `COMPLETED_COURSES_COUNT` صار يعدّ صفراً أبداً، و`EVENT_COURSE_KIND` يقارن
-- بحقلٍ صار قيمةً واحدة فيصدق دائماً. الأول يمنع الوسام عن الجميع والثاني
-- يمنحه للجميع — وكلاهما يبدو للأدمن شرطاً قائماً.

-- الوسام الذي كان يعتمد أحدهما يُعطَّل قبل حذف قاعدته. لو حُذفت القاعدة
-- وحدها لَتَحرّر وسامٌ شرطه «أتمّ ٥ دورات **و** نال شهادتين» من نصف شرطه،
-- فيُمنح لمن نال شهادتين فقط — توسيعٌ صامت لم يطلبه أحد. التعطيل يترك
-- القرار للأدمن: يعيد صياغة الشرط بالمعسكرات ثم يفعّله.
UPDATE "badges" SET "active" = false
WHERE "id" IN (
  SELECT DISTINCT "badgeId" FROM "badge_rules"
  WHERE "conditionType" IN ('COMPLETED_COURSES_COUNT', 'EVENT_COURSE_KIND')
);

DELETE FROM "badge_rules"
WHERE "conditionType" IN ('COMPLETED_COURSES_COUNT', 'EVENT_COURSE_KIND');

ALTER TABLE "badge_rules" ALTER COLUMN "conditionType" DROP DEFAULT;

ALTER TYPE "BadgeConditionType" RENAME TO "BadgeConditionType_old";
CREATE TYPE "BadgeConditionType" AS ENUM (
  'ALWAYS',
  'COMPLETED_BOOTCAMPS_COUNT',
  'CERTIFICATES_COUNT',
  'APPROVED_SUBMISSIONS_COUNT',
  'PAID_PAYMENTS_COUNT',
  'TOTAL_SPEND_SAR',
  'REGISTRATION_ORDER'
);

ALTER TABLE "badge_rules"
  ALTER COLUMN "conditionType" TYPE "BadgeConditionType"
  USING ("conditionType"::text::"BadgeConditionType");

DROP TYPE "BadgeConditionType_old";
