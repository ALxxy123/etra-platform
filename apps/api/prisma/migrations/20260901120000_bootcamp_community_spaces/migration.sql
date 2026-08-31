/*
  المجتمع يصير مساحات معسكرات.

  حقل نُلّي واحد على `forum_categories` بدل جدول جديد: المواضيع والردود
  والإشراف والإشعارات تعمل كما هي، ويتغيّر **من يراها** فقط.

  الفئات العامة السابقة تبقى بـ`courseId = NULL` — لا تُحذف (إتلاف محتوى قائم
  لا رجعة فيه) وتصير أرشيفاً لا يراه إلا الأدمن.

  ⚠️ كُتبت يدوياً لا بمولّد Prisma لسببين: خطوة التعبئة في الأسفل لا يولّدها
  المولّد، وهو يصرّ على إقحام `ALTER TABLE "mentor_applications" ALTER COLUMN
  "id" DROP DEFAULT` من انحرافٍ قائم لا علاقة له بهذا التغيير.
*/

-- 1) الحقل والقيد
ALTER TABLE "forum_categories" ADD COLUMN "courseId" UUID;

-- المعسكر مساحة واحدة لا عدّة.
CREATE UNIQUE INDEX "forum_categories_courseId_key"
  ON "forum_categories" ("courseId");

ALTER TABLE "forum_categories"
  ADD CONSTRAINT "forum_categories_courseId_fkey"
  FOREIGN KEY ("courseId") REFERENCES "courses" ("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- 2) تعبئة: مساحة لكل معسكر قائم
--
-- بدونها يفتح مشترٍ حاليٌّ صفحة المجتمع فيجدها فارغة بلا سبب مفهوم — دفع
-- ثمن معسكره ولا مساحة له.
INSERT INTO "forum_categories" ("id", "courseId", "name", "slug", "description", "order", "isActive", "createdAt", "updatedAt")
SELECT
  gen_random_uuid(),
  c."id",
  c."title",
  -- الـslug فريد: معرّف المعسكر يضمن ذلك مهما تشابهت العناوين.
  'bootcamp-' || replace(c."id"::text, '-', ''),
  'مساحة المشتركين في ' || c."title",
  0,
  true,
  now(),
  now()
FROM "courses" c
WHERE c."kind" = 'BOOTCAMP'
  AND c."deletedAt" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "forum_categories" f WHERE f."courseId" = c."id"
  );
