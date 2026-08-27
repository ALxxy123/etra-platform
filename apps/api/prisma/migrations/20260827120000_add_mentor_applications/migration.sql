-- طلبات الانضمام كمرشد.
--
-- جدول مستقلّ عن `users` لأن المتقدّم **ليس مستخدماً بعد**: التسجيل العام في
-- إترا يُنشئ طالباً دائماً، وحساب المرشد يُنشأ عند قبول طلبه — فيدخل ولا يسجّل.
--
-- والبريد غير فريد عمداً: من رُفض قد يتقدّم ثانيةً بخبرة أحدث، ومنعه يعني
-- إغلاق الباب نهائياً بخطأ قاعدة بيانات. ويُمنع التكرار **المعلَّق** وحده في
-- الخدمة، فلا يزدحم على الأدمن طلبان لشخص واحد.

CREATE TYPE "MentorApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "mentor_applications" (
  "id"                UUID NOT NULL DEFAULT gen_random_uuid(),
  "fullName"          TEXT NOT NULL,
  "email"             TEXT NOT NULL,
  "phone"             TEXT,
  "domain"            TEXT NOT NULL,
  "yearsOfExperience" INTEGER NOT NULL,
  "link"              TEXT,
  "bio"               TEXT NOT NULL,
  "status"            "MentorApplicationStatus" NOT NULL DEFAULT 'PENDING',
  "reviewedAt"        TIMESTAMP(3),
  "reviewedById"      UUID,
  "reviewNote"        TEXT,
  "createdUserId"     UUID,
  "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"         TIMESTAMP(3) NOT NULL,

  CONSTRAINT "mentor_applications_pkey" PRIMARY KEY ("id")
);

-- الفرز الافتراضي في لوحة الأدمن: المعلَّق أولاً ثم الأحدث.
CREATE INDEX "mentor_applications_status_createdAt_idx"
  ON "mentor_applications" ("status", "createdAt");

CREATE INDEX "mentor_applications_email_idx" ON "mentor_applications" ("email");

-- المراجع يبقى أثراً: حذف حساب الأدمن لا يمحو سجلّ من بتّ في الطلب.
ALTER TABLE "mentor_applications"
  ADD CONSTRAINT "mentor_applications_reviewedById_fkey"
  FOREIGN KEY ("reviewedById") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
