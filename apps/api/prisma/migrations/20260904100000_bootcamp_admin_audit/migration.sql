-- CreateEnum
CREATE TYPE "BootcampAdminAction" AS ENUM ('ENROLLMENT_CLOSED', 'ENROLLMENT_REOPENED', 'ACCESS_REVOKED', 'ACCESS_RESTORED', 'ANNOUNCEMENT_SENT');

-- CreateTable
CREATE TABLE "bootcamp_admin_audits" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "studentId" UUID,
    "action" "BootcampAdminAction" NOT NULL,
    "reason" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bootcamp_admin_audits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "bootcamp_admin_audits_courseId_createdAt_idx" ON "bootcamp_admin_audits"("courseId", "createdAt");

-- CreateIndex
CREATE INDEX "bootcamp_admin_audits_studentId_createdAt_idx" ON "bootcamp_admin_audits"("studentId", "createdAt");

-- AddForeignKey
ALTER TABLE "bootcamp_admin_audits" ADD CONSTRAINT "bootcamp_admin_audits_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bootcamp_admin_audits" ADD CONSTRAINT "bootcamp_admin_audits_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- لا مفتاح أجنبي على "courseId" عمداً: حذف المعسكر ناعم (deletedAt)، والسجلّ
-- يجب أن يعمّر بعد ما يوثّقه ولو حُذف الصفّ يوماً حذفاً صلباً.
