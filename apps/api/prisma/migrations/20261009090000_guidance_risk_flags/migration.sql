-- «إرشاد إترا» — تنبيهات التعثّر والتدخّل (§33).
-- إضافية بالكامل: جدول واحد وأربعة أنواع.
-- لا مساس بجداول المنصة ولا بجداول الإرشاد القائمة.
-- التراجع: docs/guidance/migrations/20261009090000_guidance_risk_flags.rollback.sql

-- CreateEnum
CREATE TYPE "GuidanceRiskType" AS ENUM ('INACTIVITY', 'FAILED_ATTEMPTS', 'MISSED_SESSIONS', 'RUSHED_WEAK_EVIDENCE', 'PROJECT_LATE');

-- CreateEnum
CREATE TYPE "GuidanceRiskSeverity" AS ENUM ('ATTENTION', 'HIGH');

-- CreateEnum
CREATE TYPE "GuidanceRiskStatus" AS ENUM ('OPEN', 'RESOLVED');

-- CreateEnum
CREATE TYPE "GuidanceRiskIntervention" AS ENUM ('REMINDER', 'SIMPLER_TASK', 'PREREQUISITE_REVIEW', 'PLAN_ADJUSTMENT', 'SESSION', 'OTHER');

-- CreateTable
CREATE TABLE "guidance_risk_flags" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "type" "GuidanceRiskType" NOT NULL,
    "severity" "GuidanceRiskSeverity" NOT NULL,
    "status" "GuidanceRiskStatus" NOT NULL DEFAULT 'OPEN',
    "reason" TEXT NOT NULL,
    "evidence" JSONB NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "followUpAt" TIMESTAMP(3) NOT NULL,
    "followUpNote" TEXT,
    "intervention" "GuidanceRiskIntervention",
    "resolutionNote" TEXT,
    "resolvedById" UUID,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_risk_flags_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guidance_risk_flags_status_severity_idx" ON "guidance_risk_flags"("status", "severity");

-- CreateIndex
CREATE INDEX "guidance_risk_flags_enrollmentId_status_idx" ON "guidance_risk_flags"("enrollmentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_risk_flags_enrollmentId_dedupeKey_key" ON "guidance_risk_flags"("enrollmentId", "dedupeKey");

-- AddForeignKey
ALTER TABLE "guidance_risk_flags" ADD CONSTRAINT "guidance_risk_flags_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_risk_flags" ADD CONSTRAINT "guidance_risk_flags_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ───── مكتوب يدوياً: ما لا يعبّر عنه Prisma ─────

-- تنبيه مفتوح واحد لكل نوع في الاشتراك: الحدث المتكرر يحدّث التنبيه القائم ولا يولّد آخر.
CREATE UNIQUE INDEX "guidance_risk_flags_one_open" ON "guidance_risk_flags" ("enrollmentId", "type")
  WHERE "status" = 'OPEN';
-- لا إغلاق بلا توثيق: التدخّل وملاحظته ومن أغلق ومتى — كلها أو لا شيء.
ALTER TABLE "guidance_risk_flags" ADD CONSTRAINT "guidance_risk_flags_resolution"
  CHECK (
    ("status" = 'RESOLVED') = ("resolvedAt" IS NOT NULL)
    AND ("status" = 'RESOLVED') = ("intervention" IS NOT NULL)
    AND ("status" = 'RESOLVED') = ("resolutionNote" IS NOT NULL)
    AND ("status" = 'RESOLVED') = ("resolvedById" IS NOT NULL)
  );
