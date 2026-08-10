-- المعسكرات: `Course` بصفات إضافية لا كيان مستقل.
--
-- القرار مقصود: كيان منفصل كان يعني إعادة بناء الدفع والاسترداد والكوبونات
-- والتسجيل والشهادات والمحادثات والفهرسة من الصفر، وانقسام «دوراتي» عند
-- الطالب شاشتين. الحقول أدناه كلها اختيارية فلا تمسّ دورة قائمة.

CREATE TYPE "CourseKind" AS ENUM ('COURSE', 'BOOTCAMP');

ALTER TABLE "courses"
  ADD COLUMN "kind" "CourseKind" NOT NULL DEFAULT 'COURSE',
  -- سعر الشطب المعروض بجانب السعر (٦٥٠ مشطوباً ← ٣٣٠). للعرض فقط.
  ADD COLUMN "compareAtPrice" DECIMAL(10,2),
  -- المرشد المسؤول: يملك المحتوى والجلسات والتسجيلات لا السعر ولا النشر
  ADD COLUMN "mentorId" UUID,
  ADD COLUMN "startsAt" TIMESTAMP(3),
  ADD COLUMN "endsAt" TIMESTAMP(3),
  ADD COLUMN "seats" INTEGER,
  ADD COLUMN "enrollmentClosesAt" TIMESTAMP(3),
  ADD COLUMN "discordUrl" TEXT;

-- حذف حساب المرشد لا يحذف المعسكر ولا يقطع وصول من دفع.
ALTER TABLE "courses"
  ADD CONSTRAINT "courses_mentorId_fkey"
  FOREIGN KEY ("mentorId") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- القيود في القاعدة لا في الكود: كل مسار كتابة يمرّ عليها، وأي واجهة إدارية
-- جديدة تحصل على الحماية نفسها بلا أن يتذكّرها كاتبها.

-- سعر شطب أقل من السعر أو مساوٍ له = عرض كاذب يُعرض على العميل.
ALTER TABLE "courses"
  ADD CONSTRAINT "courses_compare_at_above_price"
  CHECK ("compareAtPrice" IS NULL OR "compareAtPrice" > "price");

-- معسكر ينتهي قبل أن يبدأ يكسر حساب الحالة (قادم/جارٍ/منتهٍ) كلّه.
ALTER TABLE "courses"
  ADD CONSTRAINT "courses_dates_ordered"
  CHECK ("startsAt" IS NULL OR "endsAt" IS NULL OR "endsAt" >= "startsAt");

-- ملاحظة: لا قيد يربط `enrollmentClosesAt` بـ`startsAt` عمداً. المعسكر يبقى
-- قابلاً للبيع بعد انتهائه (المشتري يحصل على التسجيلات)، والتسجيل المتأخر
-- بعد بدء المعسكر حالة مشروعة أيضاً. الإقفال قرار تسويقي يضبطه الأدمن متى
-- شاء، لا قاعدة زمنية تفرضها القاعدة.

-- صفر مقعد يعني معسكراً لا يُشترى أصلاً؛ والسالب بلا معنى.
ALTER TABLE "courses"
  ADD CONSTRAINT "courses_seats_positive"
  CHECK ("seats" IS NULL OR "seats" > 0);

CREATE INDEX "courses_mentorId_idx" ON "courses"("mentorId");
-- قائمة المعسكرات المنشورة هي الاستعلام الأكثر تكراراً في الصفحة العامة.
CREATE INDEX "courses_kind_status_idx" ON "courses"("kind", "status");
CREATE INDEX "courses_startsAt_idx" ON "courses"("startsAt");
