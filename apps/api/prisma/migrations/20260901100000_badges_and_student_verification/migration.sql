-- الأوسمة والتوثيق الطلابي الجامعي — جداولهما وأعمدتهما.
--
-- ### لماذا جدولا `badge_rules` و`badges` منفصلان
--
-- الوسام تعريفٌ (اسم وأيقونة وندرة)، والقاعدة شرطُ استحقاقه. فصلهما يجعل
-- المحرّك يقرأ القواعد وحدها بفهرس `(eventType, active)` عند كل حدث، ويسمح
-- بوسام له أكثر من شرط أو أكثر من طريق استحقاق — بلا عمود إضافي لكل حالة.
-- والأهم: إضافة مئة وسام صارت إدخال صفوف من لوحة الإدارة لا نشر كود.
--
-- ### القيد الفريد على `user_badges`
--
-- `UNIQUE(userId, badgeId)` هو **الحارس الفعلي** ضد منح الوسام مرّتين، لا فحصٌ
-- في الخدمة. الأحداث تُعاد (طابور يعيد المحاولة، webhook يصل مرّتين، ردم
-- يدوي)، وأي حارس في الكود يمكن تجاوزه بمسار منح جديد يُكتب لاحقاً. القيد في
-- القاعدة لا يمكن تجاوزه. و`sourceEventId` بجواره للتتبّع لا للحراسة.
--
-- ### `badge_events` و`student_verification_audits` جدولا تدقيق
--
-- إلحاقيان لا يُعدَّلان: لا `updatedAt` ولا `deletedAt`، على نمط
-- `wallet_transactions`. ولا قيد تفرّد عليهما عمداً — تكرار الصفوف عند إعادة
-- إرسال حدث معلومةٌ تدقيقية مطلوبة لا خطأ يُمنع. وهما أول جدولَي تدقيق في
-- المجال، وبهما يصير سؤال «لماذا لم يُمنح هذا الوسام؟» قابلاً للإجابة.
--
-- ### `users.studentEmail` فريد
--
-- بريد جامعي واحد لحساب واحد. بدون هذا القيد يُنشئ صاحب البريد حسابات متعدّدة
-- ويوثّقها كلّها بنفس البريد، فيتحوّل خصم الطالب إلى خصم عام. والقيم العدمية
-- لا تتصادم في PostgreSQL، فغير الطلاب لا يتأثرون بالقيد إطلاقاً.
--
-- ### `payments.studentDiscountAmount` عمود مستقلّ لا مدموج في `discountAmount`
--
-- `discountAmount` يُقرأ في `recordRedemption` لبناء دفتر استهلاك الكوبونات.
-- حشو خصم الطالب فيه كان سيسجّل على الكوبون خصماً لم يمنحه، فيفسد الدفتر
-- والتقارير المبنية عليه. عمودان منفصلان يُجمعان عند الحاجة في الفاتورة.
--
-- ملاحظة: انجراف `mentor_applications.id DROP DEFAULT` الذي يرصده
-- `migrate diff` **سابق لهذه الهجرة وغير متعلّق بها**، فتُرك خارجها عمداً.

-- CreateEnum
CREATE TYPE "BadgeRarity" AS ENUM ('COMMON', 'RARE', 'EPIC', 'LEGENDARY', 'FOUNDERS');

-- CreateEnum
CREATE TYPE "BadgeEventType" AS ENUM ('ACCOUNT_CREATED', 'COURSE_COMPLETED', 'MULTIPLE_COURSES', 'BOOTCAMP_COMPLETED', 'PROJECT_COMPLETED', 'CERTIFICATE_EARNED', 'FIRST_PURCHASE', 'PURCHASE_COUNT', 'EARLY_REGISTRATION', 'ADMIN_CUSTOM');

-- CreateEnum
CREATE TYPE "BadgeConditionType" AS ENUM ('ALWAYS', 'COMPLETED_COURSES_COUNT', 'COMPLETED_BOOTCAMPS_COUNT', 'CERTIFICATES_COUNT', 'APPROVED_SUBMISSIONS_COUNT', 'PAID_PAYMENTS_COUNT', 'TOTAL_SPEND_SAR', 'REGISTRATION_ORDER', 'EVENT_COURSE_KIND');

-- CreateEnum
CREATE TYPE "BadgeOperator" AS ENUM ('EQ', 'NEQ', 'GT', 'GTE', 'LT', 'LTE', 'IN');

-- CreateEnum
CREATE TYPE "BadgeEvaluationResult" AS ENUM ('AWARDED', 'NOT_ELIGIBLE', 'ALREADY_AWARDED', 'NO_RULES', 'ERROR');

-- CreateEnum
CREATE TYPE "StudentVerificationMethod" AS ENUM ('UNIVERSITY_EMAIL', 'MANUAL_PROOF');

-- CreateEnum
CREATE TYPE "StudentProofStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "StudentVerificationAction" AS ENUM ('DOMAIN_CHECKED', 'OTP_REQUESTED', 'OTP_FAILED', 'OTP_VERIFIED', 'PROOF_SUBMITTED', 'PROOF_APPROVED', 'PROOF_REJECTED', 'REVOKED');


-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "studentDiscountAmount" DECIMAL(10,2),
ADD COLUMN     "studentDiscountPctSnapshot" DECIMAL(5,2);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "studentEmail" TEXT,
ADD COLUMN     "studentUniversityId" UUID,
ADD COLUMN     "studentVerificationMethod" "StudentVerificationMethod",
ADD COLUMN     "studentVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "studentVerifiedUntil" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "badges" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "icon" TEXT,
    "category" TEXT,
    "rarity" "BadgeRarity" NOT NULL DEFAULT 'COMMON',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "badges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "badge_rules" (
    "id" UUID NOT NULL,
    "badgeId" UUID NOT NULL,
    "eventType" "BadgeEventType" NOT NULL,
    "conditionType" "BadgeConditionType" NOT NULL,
    "operator" "BadgeOperator" NOT NULL DEFAULT 'GTE',
    "conditionValue" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "badge_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_badges" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "badgeId" UUID NOT NULL,
    "awardedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "awardReason" TEXT,
    "sourceEventId" TEXT,

    CONSTRAINT "user_badges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "badge_events" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "eventType" "BadgeEventType" NOT NULL,
    "eventData" JSONB,
    "result" "BadgeEvaluationResult" NOT NULL,
    "badgeId" UUID,
    "sourceEventId" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "badge_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "universities" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "acceptedDomains" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "universities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_email_otps" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "universityId" UUID NOT NULL,
    "universityEmail" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_email_otps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_proof_requests" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "universityId" UUID,
    "universityNameRaw" TEXT,
    "universityEmail" TEXT,
    "proofUrl" TEXT NOT NULL,
    "status" "StudentProofStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" UUID,
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_proof_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_verification_audits" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "action" "StudentVerificationAction" NOT NULL,
    "universityEmail" TEXT,
    "universityId" UUID,
    "success" BOOLEAN NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_verification_audits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "badges_slug_key" ON "badges"("slug");

-- CreateIndex
CREATE INDEX "badges_active_idx" ON "badges"("active");

-- CreateIndex
CREATE INDEX "badges_category_idx" ON "badges"("category");

-- CreateIndex
CREATE INDEX "badges_deletedAt_idx" ON "badges"("deletedAt");

-- CreateIndex
CREATE INDEX "badge_rules_badgeId_idx" ON "badge_rules"("badgeId");

-- CreateIndex
CREATE INDEX "badge_rules_eventType_active_idx" ON "badge_rules"("eventType", "active");

-- CreateIndex
CREATE INDEX "user_badges_userId_idx" ON "user_badges"("userId");

-- CreateIndex
CREATE INDEX "user_badges_badgeId_idx" ON "user_badges"("badgeId");

-- CreateIndex
CREATE UNIQUE INDEX "user_badges_userId_badgeId_key" ON "user_badges"("userId", "badgeId");

-- CreateIndex
CREATE INDEX "badge_events_userId_createdAt_idx" ON "badge_events"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "badge_events_eventType_createdAt_idx" ON "badge_events"("eventType", "createdAt");

-- CreateIndex
CREATE INDEX "badge_events_badgeId_idx" ON "badge_events"("badgeId");

-- CreateIndex
CREATE INDEX "badge_events_result_idx" ON "badge_events"("result");

-- CreateIndex
CREATE UNIQUE INDEX "universities_slug_key" ON "universities"("slug");

-- CreateIndex
CREATE INDEX "universities_active_idx" ON "universities"("active");

-- CreateIndex
CREATE INDEX "universities_deletedAt_idx" ON "universities"("deletedAt");

-- CreateIndex
CREATE INDEX "student_email_otps_userId_idx" ON "student_email_otps"("userId");

-- CreateIndex
CREATE INDEX "student_email_otps_universityId_idx" ON "student_email_otps"("universityId");

-- CreateIndex
CREATE INDEX "student_email_otps_expiresAt_idx" ON "student_email_otps"("expiresAt");

-- CreateIndex
CREATE INDEX "student_proof_requests_status_createdAt_idx" ON "student_proof_requests"("status", "createdAt");

-- CreateIndex
CREATE INDEX "student_proof_requests_userId_idx" ON "student_proof_requests"("userId");

-- CreateIndex
CREATE INDEX "student_verification_audits_userId_createdAt_idx" ON "student_verification_audits"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "student_verification_audits_action_createdAt_idx" ON "student_verification_audits"("action", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "users_studentEmail_key" ON "users"("studentEmail");

-- CreateIndex
CREATE INDEX "users_studentVerifiedUntil_idx" ON "users"("studentVerifiedUntil");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_studentUniversityId_fkey" FOREIGN KEY ("studentUniversityId") REFERENCES "universities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_rules" ADD CONSTRAINT "badge_rules_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "badges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_badges" ADD CONSTRAINT "user_badges_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_badges" ADD CONSTRAINT "user_badges_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "badges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_events" ADD CONSTRAINT "badge_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_events" ADD CONSTRAINT "badge_events_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "badges"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_email_otps" ADD CONSTRAINT "student_email_otps_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_email_otps" ADD CONSTRAINT "student_email_otps_universityId_fkey" FOREIGN KEY ("universityId") REFERENCES "universities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_proof_requests" ADD CONSTRAINT "student_proof_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_proof_requests" ADD CONSTRAINT "student_proof_requests_universityId_fkey" FOREIGN KEY ("universityId") REFERENCES "universities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_proof_requests" ADD CONSTRAINT "student_proof_requests_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_verification_audits" ADD CONSTRAINT "student_verification_audits_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
