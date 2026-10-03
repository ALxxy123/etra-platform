-- «إرشاد إترا» — التقييم الختامي وشهادة الإتمام (§21).
-- إضافية بالكامل: جدولان ونوع وتسلسل لأرقام الشهادات، ومُشغّل على جدول إرشاد جديد.
-- لا مساس بجداول المنصة ولا بجداول الإرشاد القائمة.
-- التراجع: docs/guidance/migrations/20261007090000_guidance_completion.rollback.sql

-- CreateEnum
CREATE TYPE "GuidanceCertificateKind" AS ENUM ('GUIDANCE', 'SPRINT');

-- CreateTable
CREATE TABLE "guidance_final_assessments" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "assessorId" UUID NOT NULL,
    "summary" TEXT NOT NULL,
    "developmentPoints" TEXT NOT NULL,
    "verification" TEXT,
    "readiness" TEXT,
    "recommendation" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_final_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_certificates" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "verifyCode" TEXT NOT NULL,
    "kind" "GuidanceCertificateKind" NOT NULL,
    "holderName" TEXT NOT NULL,
    "trackTitle" TEXT NOT NULL,
    "packageName" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedById" UUID,
    "revokeReason" TEXT,

    CONSTRAINT "guidance_certificates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "guidance_final_assessments_enrollmentId_key" ON "guidance_final_assessments"("enrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_certificates_enrollmentId_key" ON "guidance_certificates"("enrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_certificates_number_key" ON "guidance_certificates"("number");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_certificates_verifyCode_key" ON "guidance_certificates"("verifyCode");

-- CreateIndex
CREATE INDEX "guidance_certificates_issuedAt_idx" ON "guidance_certificates"("issuedAt");

-- AddForeignKey
ALTER TABLE "guidance_final_assessments" ADD CONSTRAINT "guidance_final_assessments_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_final_assessments" ADD CONSTRAINT "guidance_final_assessments_assessorId_fkey" FOREIGN KEY ("assessorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_certificates" ADD CONSTRAINT "guidance_certificates_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_certificates" ADD CONSTRAINT "guidance_certificates_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ───── مكتوب يدوياً: ما لا يعبّر عنه Prisma ─────

-- أرقام الشهادات من تسلسل: لا يُعاد رقم ولو تراجعت المعاملة أو أُلغيت الشهادة.
CREATE SEQUENCE "guidance_certificate_number_seq" START 1;

-- الإلغاء يُسجَّل كاملاً أو لا يُسجَّل: التاريخ والمُلغي والسبب معاً.
ALTER TABLE "guidance_certificates" ADD CONSTRAINT "guidance_certificates_revoked"
  CHECK (
    ("revokedAt" IS NULL AND "revokedById" IS NULL AND "revokeReason" IS NULL)
    OR ("revokedAt" IS NOT NULL AND "revokedById" IS NOT NULL AND "revokeReason" IS NOT NULL)
  );

-- هوية الشهادة ثابتة: لا حذف، ولا تغيير للرقم أو رمز التحقق أو اللقطات — الإلغاء وحده يتغيّر.
CREATE FUNCTION guidance_certificates_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'guidance certificates are never deleted' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."number" IS DISTINCT FROM OLD."number"
     OR NEW."verifyCode" IS DISTINCT FROM OLD."verifyCode"
     OR NEW."enrollmentId" IS DISTINCT FROM OLD."enrollmentId"
     OR NEW."kind" IS DISTINCT FROM OLD."kind"
     OR NEW."holderName" IS DISTINCT FROM OLD."holderName"
     OR NEW."trackTitle" IS DISTINCT FROM OLD."trackTitle"
     OR NEW."packageName" IS DISTINCT FROM OLD."packageName"
     OR NEW."issuedAt" IS DISTINCT FROM OLD."issuedAt" THEN
    RAISE EXCEPTION 'guidance certificate identity is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "guidance_certificates_identity" BEFORE UPDATE OR DELETE ON "guidance_certificates"
  FOR EACH ROW EXECUTE FUNCTION guidance_certificates_identity();
