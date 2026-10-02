-- «إرشاد إترا» — الباقات وإصداراتها، الاشتراك ووسيط دفعه، رصيد الاستحقاقات ودفتره، وقائمة الانتظار.
-- إضافية بالكامل: سبعة جداول وسبعة أنواع جديدة، وعمود اختياري على جدول إرشاد
-- (guidance_tracks). لا مساس بجداول المنصة — `payments` بلا عمود جديد.
-- التراجع: docs/guidance/migrations/20261002090000_guidance_packages.rollback.sql

-- CreateEnum
CREATE TYPE "GuidancePackageTier" AS ENUM ('BASIC', 'PRO', 'ULTIMATE');

-- CreateEnum
CREATE TYPE "GuidancePackageVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'RETIRED');

-- CreateEnum
CREATE TYPE "GuidanceEnrollmentStatus" AS ENUM ('PENDING_PAYMENT', 'PENDING_MATCH', 'DIAGNOSIS', 'ACTIVE', 'PAUSED', 'COMPLETED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "GuidancePaymentPurpose" AS ENUM ('PURCHASE', 'UPGRADE', 'RENEWAL', 'REPURCHASE');

-- CreateEnum
CREATE TYPE "GuidanceEnrollmentPaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "GuidanceLedgerEntryType" AS ENUM ('GRANT', 'RESERVE', 'CONSUME', 'RELEASE', 'REVOKE');

-- CreateEnum
CREATE TYPE "GuidanceWaitlistStatus" AS ENUM ('WAITING', 'NOTIFIED', 'CANCELLED', 'CONVERTED');

-- AlterTable
ALTER TABLE "guidance_tracks" ADD COLUMN     "enrollmentCapacity" INTEGER;

-- CreateTable
CREATE TABLE "guidance_packages" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tier" "GuidancePackageTier" NOT NULL,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "guidance_packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_package_versions" (
    "id" UUID NOT NULL,
    "packageId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "GuidancePackageVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "price" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "durationWeeks" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "entitlements" JSONB NOT NULL,
    "createdById" UUID NOT NULL,
    "publishedById" UUID,
    "publishedAt" TIMESTAMP(3),
    "retiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_package_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_enrollments" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "trackVersionId" UUID NOT NULL,
    "packageId" UUID NOT NULL,
    "packageVersionId" UUID NOT NULL,
    "assessmentResultId" UUID,
    "status" "GuidanceEnrollmentStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "checkoutKey" TEXT,
    "entitlementSnapshot" JSONB NOT NULL,
    "holdExpiresAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_enrollment_payments" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "purpose" "GuidancePaymentPurpose" NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "status" "GuidanceEnrollmentPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_enrollment_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_entitlement_balances" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "granted" INTEGER NOT NULL DEFAULT 0,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "consumed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_entitlement_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_credit_ledger" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "balanceId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "type" "GuidanceLedgerEntryType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "reservationId" UUID,
    "reason" TEXT,
    "actorId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_credit_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_waitlist_entries" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "packageId" UUID,
    "status" "GuidanceWaitlistStatus" NOT NULL DEFAULT 'WAITING',
    "notifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_waitlist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guidance_packages_archivedAt_sortOrder_idx" ON "guidance_packages"("archivedAt", "sortOrder");

-- CreateIndex
CREATE INDEX "guidance_package_versions_status_idx" ON "guidance_package_versions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_package_versions_packageId_version_key" ON "guidance_package_versions"("packageId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_enrollments_checkoutKey_key" ON "guidance_enrollments"("checkoutKey");

-- CreateIndex
CREATE INDEX "guidance_enrollments_userId_status_idx" ON "guidance_enrollments"("userId", "status");

-- CreateIndex
CREATE INDEX "guidance_enrollments_trackId_status_idx" ON "guidance_enrollments"("trackId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_enrollment_payments_paymentId_key" ON "guidance_enrollment_payments"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_enrollment_payments_idempotencyKey_key" ON "guidance_enrollment_payments"("idempotencyKey");

-- CreateIndex
CREATE INDEX "guidance_enrollment_payments_enrollmentId_idx" ON "guidance_enrollment_payments"("enrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_entitlement_balances_enrollmentId_key_key" ON "guidance_entitlement_balances"("enrollmentId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_credit_ledger_idempotencyKey_key" ON "guidance_credit_ledger"("idempotencyKey");

-- CreateIndex
CREATE INDEX "guidance_credit_ledger_enrollmentId_createdAt_idx" ON "guidance_credit_ledger"("enrollmentId", "createdAt");

-- CreateIndex
CREATE INDEX "guidance_credit_ledger_balanceId_idx" ON "guidance_credit_ledger"("balanceId");

-- CreateIndex
CREATE INDEX "guidance_waitlist_entries_trackId_status_createdAt_idx" ON "guidance_waitlist_entries"("trackId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "guidance_package_versions" ADD CONSTRAINT "guidance_package_versions_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "guidance_packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_package_versions" ADD CONSTRAINT "guidance_package_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_package_versions" ADD CONSTRAINT "guidance_package_versions_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollments" ADD CONSTRAINT "guidance_enrollments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollments" ADD CONSTRAINT "guidance_enrollments_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "guidance_tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollments" ADD CONSTRAINT "guidance_enrollments_trackVersionId_fkey" FOREIGN KEY ("trackVersionId") REFERENCES "guidance_track_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollments" ADD CONSTRAINT "guidance_enrollments_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "guidance_packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollments" ADD CONSTRAINT "guidance_enrollments_packageVersionId_fkey" FOREIGN KEY ("packageVersionId") REFERENCES "guidance_package_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollments" ADD CONSTRAINT "guidance_enrollments_assessmentResultId_fkey" FOREIGN KEY ("assessmentResultId") REFERENCES "guidance_assessment_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollment_payments" ADD CONSTRAINT "guidance_enrollment_payments_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollment_payments" ADD CONSTRAINT "guidance_enrollment_payments_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_entitlement_balances" ADD CONSTRAINT "guidance_entitlement_balances_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_credit_ledger" ADD CONSTRAINT "guidance_credit_ledger_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_credit_ledger" ADD CONSTRAINT "guidance_credit_ledger_balanceId_fkey" FOREIGN KEY ("balanceId") REFERENCES "guidance_entitlement_balances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_credit_ledger" ADD CONSTRAINT "guidance_credit_ledger_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "guidance_credit_ledger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_credit_ledger" ADD CONSTRAINT "guidance_credit_ledger_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_waitlist_entries" ADD CONSTRAINT "guidance_waitlist_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_waitlist_entries" ADD CONSTRAINT "guidance_waitlist_entries_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "guidance_tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_waitlist_entries" ADD CONSTRAINT "guidance_waitlist_entries_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "guidance_packages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ───── مكتوب يدوياً: ما لا يعبّر عنه Prisma ─────

-- الـslug يُعاد استعماله بعد الأرشفة؛ الباقة المؤرشفة تبقى لما بيع منها.
CREATE UNIQUE INDEX "guidance_packages_slug_live" ON "guidance_packages"("slug") WHERE "archivedAt" IS NULL;

-- إصدار منشور واحد ومسودة واحدة لكل باقة.
CREATE UNIQUE INDEX "guidance_package_versions_one_published" ON "guidance_package_versions"("packageId") WHERE "status" = 'PUBLISHED';
CREATE UNIQUE INDEX "guidance_package_versions_one_draft" ON "guidance_package_versions"("packageId") WHERE "status" = 'DRAFT';

-- اشتراك حيّ واحد لكل طالب في المسار (ومنه ما ينتظر الدفع).
CREATE UNIQUE INDEX "guidance_enrollments_one_live" ON "guidance_enrollments"("userId", "trackId") WHERE "status" IN ('PENDING_PAYMENT', 'PENDING_MATCH', 'DIAGNOSIS', 'ACTIVE', 'PAUSED');

-- الحجز يُغلق مرة واحدة: إما استهلاك وإما تحرير.
CREATE UNIQUE INDEX "guidance_ledger_one_settlement" ON "guidance_credit_ledger"("reservationId") WHERE "type" IN ('CONSUME', 'RELEASE');

-- انتظار واحد لكل طالب في المسار.
CREATE UNIQUE INDEX "guidance_waitlist_one_waiting" ON "guidance_waitlist_entries"("userId", "trackId") WHERE "status" = 'WAITING';

-- الرصيد على صفّه: لا سالب، ولا حجز واستهلاك فوق الممنوح. هذا القيد يرى صفّه
-- وحده؛ منع الإنفاق المزدوج بقفل الصفّ (SELECT … FOR UPDATE) في كل عملية.
ALTER TABLE "guidance_entitlement_balances" ADD CONSTRAINT "guidance_balances_within_granted"
  CHECK ("granted" >= 0 AND "reserved" >= 0 AND "consumed" >= 0 AND "reserved" + "consumed" <= "granted");

-- قيود الدفتر: كمية موجبة، والاستهلاك والتحرير وحدهما يحملان قيد الحجز.
ALTER TABLE "guidance_credit_ledger" ADD CONSTRAINT "guidance_ledger_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "guidance_credit_ledger" ADD CONSTRAINT "guidance_ledger_reservation_link"
  CHECK (("type" IN ('CONSUME', 'RELEASE')) = ("reservationId" IS NOT NULL));

-- إصدار الباقة: سعر لا يقلّ عن ريال (حدّ البوابة)، ومدة ١–٥٢ أسبوعاً، وتاريخ نشر لغير المسودة.
ALTER TABLE "guidance_package_versions" ADD CONSTRAINT "guidance_package_versions_price_min" CHECK ("price" >= 1);
ALTER TABLE "guidance_package_versions" ADD CONSTRAINT "guidance_package_versions_duration" CHECK ("durationWeeks" BETWEEN 1 AND 52);
ALTER TABLE "guidance_package_versions" ADD CONSTRAINT "guidance_package_versions_published_at"
  CHECK (("status" = 'DRAFT') = ("publishedAt" IS NULL));

ALTER TABLE "guidance_enrollment_payments" ADD CONSTRAINT "guidance_enrollment_payments_amount" CHECK ("amount" >= 0);
ALTER TABLE "guidance_tracks" ADD CONSTRAINT "guidance_tracks_capacity_nonnegative"
  CHECK ("enrollmentCapacity" IS NULL OR "enrollmentCapacity" >= 0);

-- لا اشتراك يتجاوز «بانتظار الدفع» بلا تاريخ دفع.
ALTER TABLE "guidance_enrollments" ADD CONSTRAINT "guidance_enrollments_paid_beyond_pending"
  CHECK ("status" IN ('PENDING_PAYMENT', 'CANCELLED') OR "paidAt" IS NOT NULL);
