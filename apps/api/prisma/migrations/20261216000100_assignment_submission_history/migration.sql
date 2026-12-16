-- مركز التسليمات والتقييمات: سجلّ تقييمات لا يُعدَّل + إعادة فتح التسليم.
--
-- إضافي بحت وآمن على البيانات القائمة:
-- - أعمدة `assignment_submissions` الجديدة إمّا قابلة للفراغ بلا قيمة افتراضية،
--   أو بقيمة افتراضية ثابتة (`version`=0، `attempt`=1)؛ في PostgreSQL 11+ لا
--   يُعاد كتابة الجدول لأيٍّ منها، والتسليمات المقيّمة قبل التحديث تبقى كما هي
--   وتظهر في المركز الجديد بلا إعادة تقييم ولا تسليم.
-- - جدول السجلّ جديد، ولا مفاتيح أجنبية فيه عن قصد (يعمّر بعد ما يوثّقه).
-- - لا يُعدَّل أي صفّ قائم.

-- CreateEnum
CREATE TYPE "SubmissionEventType" AS ENUM ('SUBMITTED', 'RESUBMITTED', 'REVIEWED', 'REVIEW_UPDATED', 'REOPENED');

-- AlterTable
ALTER TABLE "assignment_submissions"
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "attempt" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "reopenReason" TEXT,
  ADD COLUMN "reopenInstructions" TEXT,
  ADD COLUMN "reopenedAt" TIMESTAMP(3),
  ADD COLUMN "reopenedById" UUID,
  ADD COLUMN "resubmitDueAt" TIMESTAMP(3);

ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_version_nonnegative"
  CHECK ("version" >= 0);
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_attempt_positive"
  CHECK ("attempt" >= 1);

-- CreateTable
CREATE TABLE "assignment_submission_events" (
    "id" UUID NOT NULL,
    "submissionId" UUID NOT NULL,
    "assignmentId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "actorRole" TEXT NOT NULL,
    "type" "SubmissionEventType" NOT NULL,
    "reason" TEXT,
    "fromStatus" "SubmissionStatus",
    "toStatus" "SubmissionStatus" NOT NULL,
    "attempt" INTEGER NOT NULL,
    "before" JSONB,
    "after" JSONB NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assignment_submission_events_pkey" PRIMARY KEY ("id")
);

-- تعديل التقييم وإعادة الفتح لا يُقبلان بلا سبب مكتوب — حتى لو تجاوز أحدٌ الخدمة.
ALTER TABLE "assignment_submission_events" ADD CONSTRAINT "assignment_submission_events_reason_required"
  CHECK ("type" NOT IN ('REVIEW_UPDATED', 'REOPENED') OR char_length(btrim(coalesce("reason", ''))) >= 5);

-- CreateIndex
CREATE INDEX "assignment_submissions_assignmentId_status_idx" ON "assignment_submissions"("assignmentId", "status");
CREATE INDEX "assignment_submission_events_submissionId_createdAt_idx" ON "assignment_submission_events"("submissionId", "createdAt");
CREATE INDEX "assignment_submission_events_courseId_createdAt_idx" ON "assignment_submission_events"("courseId", "createdAt");
CREATE INDEX "assignment_submission_events_actorId_createdAt_idx" ON "assignment_submission_events"("actorId", "createdAt");

-- السجلّ للإضافة فقط: لا تعديل ولا حذف.
CREATE FUNCTION assignment_submission_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'assignment submission events are append-only' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER "assignment_submission_events_append_only" BEFORE UPDATE OR DELETE ON "assignment_submission_events"
  FOR EACH ROW EXECUTE FUNCTION assignment_submission_events_append_only();
