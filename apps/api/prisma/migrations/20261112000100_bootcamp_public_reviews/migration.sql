-- آراء الخرّيجين المنشورة في صفحة المعسكر العامة. إضافة فقط: نوع جديد وأعمدة
-- قابلة للفراغ على `bootcamp_feedback`. الردود القائمة تبقى بلا رأي عام —
-- إجاباتها وُعد أصحابها أنها للفريق وحده، فلا يُنشر منها شيء بأثر رجعي.
CREATE TYPE "BootcampReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

ALTER TABLE "bootcamp_feedback"
  ADD COLUMN "publicReview" VARCHAR(600),
  ADD COLUMN "publicReviewStatus" "BootcampReviewStatus",
  ADD COLUMN "publicReviewConsentAt" TIMESTAMP(3),
  ADD COLUMN "publicReviewDecidedAt" TIMESTAMP(3),
  ADD COLUMN "publicReviewDecidedById" UUID;

ALTER TABLE "bootcamp_feedback"
  ADD CONSTRAINT "bootcamp_feedback_publicReviewDecidedById_fkey"
  FOREIGN KEY ("publicReviewDecidedById") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- النصّ والحالة يسيران معاً: لا حالة بلا نصّ ولا نصّ بلا حالة.
ALTER TABLE "bootcamp_feedback"
  ADD CONSTRAINT "bootcamp_feedback_public_review_pair_check"
  CHECK (("publicReview" IS NULL) = ("publicReviewStatus" IS NULL));

CREATE INDEX "bootcamp_feedback_public_review_idx"
  ON "bootcamp_feedback"("courseId", "publicReviewStatus", "publicReviewDecidedAt");
