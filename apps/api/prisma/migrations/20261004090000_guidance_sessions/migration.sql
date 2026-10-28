-- «إرشاد إترا» — مواعيد مرشد الإرشاد وجلسات الباقة (الحجز من رصيد الدفتر).
-- إضافية بالكامل: جدولان ونوعان جديدان. لا مساس بجداول المنصة ولا بجلسات
-- المعسكرات.
-- التراجع: docs/guidance/migrations/20261004090000_guidance_sessions.rollback.sql

-- CreateEnum
CREATE TYPE "GuidanceSessionPurpose" AS ENUM ('DIAGNOSIS', 'FOLLOW_UP');

-- CreateEnum
CREATE TYPE "GuidanceSessionStatus" AS ENUM ('BOOKED', 'COMPLETED', 'CANCELLED', 'LATE_CANCELLED', 'CANCELLED_BY_STAFF', 'STUDENT_NO_SHOW', 'MENTOR_NO_SHOW');

-- CreateTable
CREATE TABLE "guidance_mentor_slots" (
    "id" UUID NOT NULL,
    "mentorId" UUID NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "minutes" INTEGER NOT NULL,
    "meetingUrl" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_mentor_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_sessions" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "mentorId" UUID NOT NULL,
    "slotId" UUID NOT NULL,
    "purpose" "GuidanceSessionPurpose" NOT NULL,
    "status" "GuidanceSessionStatus" NOT NULL DEFAULT 'BOOKED',
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "agenda" TEXT NOT NULL,
    "reservationId" UUID NOT NULL,
    "rescheduleCount" INTEGER NOT NULL DEFAULT 0,
    "summary" TEXT,
    "nextSteps" TEXT,
    "internalNotes" TEXT,
    "outcomeAt" TIMESTAMP(3),
    "outcomeById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "cancelledById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guidance_mentor_slots_mentorId_startAt_idx" ON "guidance_mentor_slots"("mentorId", "startAt");

-- CreateIndex
CREATE INDEX "guidance_mentor_slots_startAt_cancelledAt_idx" ON "guidance_mentor_slots"("startAt", "cancelledAt");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_sessions_reservationId_key" ON "guidance_sessions"("reservationId");

-- CreateIndex
CREATE INDEX "guidance_sessions_enrollmentId_startAt_idx" ON "guidance_sessions"("enrollmentId", "startAt");

-- CreateIndex
CREATE INDEX "guidance_sessions_mentorId_startAt_idx" ON "guidance_sessions"("mentorId", "startAt");

-- CreateIndex
CREATE INDEX "guidance_sessions_status_startAt_idx" ON "guidance_sessions"("status", "startAt");

-- AddForeignKey
ALTER TABLE "guidance_mentor_slots" ADD CONSTRAINT "guidance_mentor_slots_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "guidance_mentors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_mentor_slots" ADD CONSTRAINT "guidance_mentor_slots_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_sessions" ADD CONSTRAINT "guidance_sessions_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_sessions" ADD CONSTRAINT "guidance_sessions_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "guidance_mentors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_sessions" ADD CONSTRAINT "guidance_sessions_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "guidance_mentor_slots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_sessions" ADD CONSTRAINT "guidance_sessions_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "guidance_credit_ledger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_sessions" ADD CONSTRAINT "guidance_sessions_outcomeById_fkey" FOREIGN KEY ("outcomeById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_sessions" ADD CONSTRAINT "guidance_sessions_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ───── مكتوب يدوياً: ما لا يعبّر عنه Prisma ─────

-- جلسة واحدة تشغل الموعد. الإلغاء — في وقته أو متأخراً أو من الفريق — يعيده متاحاً.
CREATE UNIQUE INDEX "guidance_sessions_slot_taken" ON "guidance_sessions"("slotId") WHERE "status" IN ('BOOKED', 'COMPLETED', 'STUDENT_NO_SHOW', 'MENTOR_NO_SHOW');

-- حجز مفتوح واحد لكل اشتراك: لا يحتكر طالب مواعيد مرشده.
CREATE UNIQUE INDEX "guidance_sessions_one_open" ON "guidance_sessions"("enrollmentId") WHERE "status" = 'BOOKED';

ALTER TABLE "guidance_mentor_slots" ADD CONSTRAINT "guidance_mentor_slots_minutes"
  CHECK ("minutes" IN (30, 45, 60));
ALTER TABLE "guidance_mentor_slots" ADD CONSTRAINT "guidance_mentor_slots_span"
  CHECK ("endAt" = "startAt" + make_interval(mins => "minutes"));

ALTER TABLE "guidance_sessions" ADD CONSTRAINT "guidance_sessions_span"
  CHECK ("endAt" > "startAt");
ALTER TABLE "guidance_sessions" ADD CONSTRAINT "guidance_sessions_agenda_length"
  CHECK (char_length("agenda") BETWEEN 10 AND 1000);
ALTER TABLE "guidance_sessions" ADD CONSTRAINT "guidance_sessions_completed_summary"
  CHECK ("status" <> 'COMPLETED' OR ("summary" IS NOT NULL AND "nextSteps" IS NOT NULL));
ALTER TABLE "guidance_sessions" ADD CONSTRAINT "guidance_sessions_outcome_marked"
  CHECK (("status" IN ('COMPLETED', 'STUDENT_NO_SHOW', 'MENTOR_NO_SHOW')) = ("outcomeAt" IS NOT NULL));
ALTER TABLE "guidance_sessions" ADD CONSTRAINT "guidance_sessions_cancel_marked"
  CHECK (("status" IN ('CANCELLED', 'LATE_CANCELLED', 'CANCELLED_BY_STAFF')) = ("cancelledAt" IS NOT NULL));
