-- نموذج طلب الانضمام المفصّل لبرنامج السفراء: الطلب العام بلا حساب (بالبريد)،
-- وأسئلة الفرز، وفرز الأدمن قبل القرار. إضافات فقط، والطلبات القائمة تُملأ
-- ببريد أصحابها قبل أن يصير العمود إلزامياً.

-- AlterTable
ALTER TABLE "ambassador_applications" ADD COLUMN     "agreedTerms" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "audienceTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "email" TEXT,
ADD COLUMN     "etraRelation" TEXT,
ADD COLUMN     "followersRange" TEXT,
ADD COLUMN     "hasPriorExperience" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "internalNote" TEXT,
ADD COLUMN     "isAdult" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "monthlyGoal" TEXT,
ADD COLUMN     "occupation" TEXT,
ADD COLUMN     "otherLinks" TEXT,
ADD COLUMN     "platforms" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "primaryLink" TEXT,
ADD COLUMN     "priorExperience" TEXT,
ADD COLUMN     "promotionPlan" TEXT,
ADD COLUMN     "rating" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shortlisted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "topics" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "triagedAt" TIMESTAMP(3),
ADD COLUMN     "triagedById" UUID,
ADD COLUMN     "weeklyHours" TEXT,
ALTER COLUMN "userId" DROP NOT NULL;

-- الطلبات القائمة كلها من حسابات: بريد صاحب الحساب هو بريد الطلب.
UPDATE "ambassador_applications" AS a
SET "email" = lower(u."email")
FROM "users" AS u
WHERE a."userId" = u."id" AND a."email" IS NULL;

ALTER TABLE "ambassador_applications" ALTER COLUMN "email" SET NOT NULL;

-- CreateIndex
CREATE INDEX "ambassador_applications_email_idx" ON "ambassador_applications"("email");

-- الحساب المحذوف لا يمحو طلبه — سجلّ القرار يبقى.
ALTER TABLE "ambassador_applications" DROP CONSTRAINT "ambassador_applications_userId_fkey";
ALTER TABLE "ambassador_applications" ADD CONSTRAINT "ambassador_applications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
