-- «إرشاد إترا» — ملفات الأدلة المرفوعة (§18).
-- إضافية بالكامل: جدول واحد ومُشغّل عليه.
-- لا مساس بجداول المنصة ولا بجداول الإرشاد القائمة.
-- التراجع: docs/guidance/migrations/20261010090000_guidance_evidence_files.rollback.sql

-- CreateTable
CREATE TABLE "guidance_evidence_files" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "uploadedById" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "submissionId" UUID,
    "attachedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_evidence_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guidance_evidence_files_enrollmentId_submissionId_idx" ON "guidance_evidence_files"("enrollmentId", "submissionId");

-- CreateIndex
CREATE INDEX "guidance_evidence_files_submissionId_idx" ON "guidance_evidence_files"("submissionId");

-- CreateIndex
CREATE INDEX "guidance_evidence_files_createdAt_idx" ON "guidance_evidence_files"("createdAt");

-- AddForeignKey
ALTER TABLE "guidance_evidence_files" ADD CONSTRAINT "guidance_evidence_files_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_evidence_files" ADD CONSTRAINT "guidance_evidence_files_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_evidence_files" ADD CONSTRAINT "guidance_evidence_files_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "guidance_submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ───── مكتوب يدوياً: ما لا يعبّر عنه Prisma ─────

-- ١٠ ميغابايت سقف الملف — في القاعدة أيضاً لا في الخادم وحده.
ALTER TABLE "guidance_evidence_files" ADD CONSTRAINT "guidance_evidence_files_size"
  CHECK ("size" > 0 AND "size" <= 10485760 AND octet_length("data") = "size");
ALTER TABLE "guidance_evidence_files" ADD CONSTRAINT "guidance_evidence_files_attached"
  CHECK (("submissionId" IS NULL) = ("attachedAt" IS NULL));

-- الملف دليل: محتواه لا يتغيّر بعد رفعه، وبعد دخوله تسليماً لا يُعدَّل ولا يُحذف.
-- قبل التسليم يُسمح بأمرين فقط: ربطه بتسليمه، أو حذفه.
CREATE FUNCTION guidance_evidence_files_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."submissionId" IS NOT NULL THEN
    RAISE EXCEPTION 'guidance evidence file is part of an immutable submission' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (
    NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."enrollmentId" IS DISTINCT FROM OLD."enrollmentId"
    OR NEW."uploadedById" IS DISTINCT FROM OLD."uploadedById"
    OR NEW."fileName" IS DISTINCT FROM OLD."fileName"
    OR NEW."contentType" IS DISTINCT FROM OLD."contentType"
    OR NEW."size" IS DISTINCT FROM OLD."size"
    OR NEW."sha256" IS DISTINCT FROM OLD."sha256"
    OR NEW."data" IS DISTINCT FROM OLD."data"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
  ) THEN
    RAISE EXCEPTION 'guidance evidence file content is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "guidance_evidence_files_frozen" BEFORE UPDATE OR DELETE ON "guidance_evidence_files"
  FOR EACH ROW EXECUTE FUNCTION guidance_evidence_files_frozen();
