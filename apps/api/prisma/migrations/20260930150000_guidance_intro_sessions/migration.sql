-- «إرشاد إترا» — الجلسة التعريفية المجانية (١٥ دقيقة): مواعيد يفتحها الفريق وحجوزات الطلاب.
-- إضافية بالكامل: جدولان ونوعان جديدان، ولا مساس بجداول المنصة.
-- التراجع: docs/guidance/migrations/20260930150000_guidance_intro_sessions.rollback.sql

-- CreateEnum
CREATE TYPE "GuidanceIntroStatus" AS ENUM ('BOOKED', 'CANCELLED', 'LATE_CANCELLED', 'CANCELLED_BY_STAFF', 'COMPLETED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "GuidanceIntroOutcome" AS ENUM ('INTERESTED', 'UNDECIDED', 'NEEDS_FOUNDATION', 'NOT_FIT');

-- CreateTable
CREATE TABLE "guidance_intro_slots" (
    "id" UUID NOT NULL,
    "hostId" UUID NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "meetingUrl" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_intro_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_intro_bookings" (
    "id" UUID NOT NULL,
    "slotId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "GuidanceIntroStatus" NOT NULL DEFAULT 'BOOKED',
    "reason" TEXT NOT NULL,
    "outcome" "GuidanceIntroOutcome",
    "outcomeNotes" TEXT,
    "markedById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "markedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_intro_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guidance_intro_slots_startAt_cancelledAt_idx" ON "guidance_intro_slots"("startAt", "cancelledAt");

-- CreateIndex
CREATE INDEX "guidance_intro_slots_hostId_startAt_idx" ON "guidance_intro_slots"("hostId", "startAt");

-- CreateIndex
CREATE INDEX "guidance_intro_bookings_userId_status_idx" ON "guidance_intro_bookings"("userId", "status");

-- CreateIndex
CREATE INDEX "guidance_intro_bookings_slotId_idx" ON "guidance_intro_bookings"("slotId");

-- AddForeignKey
ALTER TABLE "guidance_intro_slots" ADD CONSTRAINT "guidance_intro_slots_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_intro_slots" ADD CONSTRAINT "guidance_intro_slots_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_intro_bookings" ADD CONSTRAINT "guidance_intro_bookings_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "guidance_intro_slots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_intro_bookings" ADD CONSTRAINT "guidance_intro_bookings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_intro_bookings" ADD CONSTRAINT "guidance_intro_bookings_markedById_fkey" FOREIGN KEY ("markedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ───── مكتوب يدوياً: ما لا يعبّر عنه Prisma ─────

-- حجز واحد يشغل الموعد (نشطاً أو مستهلَكاً). الإلغاء في وقته — ومنه المتأخر
-- وإلغاء الفريق — يعيد الموعد متاحاً لغيره.
CREATE UNIQUE INDEX "guidance_intro_bookings_slot_taken" ON "guidance_intro_bookings"("slotId") WHERE "status" IN ('BOOKED', 'COMPLETED', 'NO_SHOW');

-- حجز مفتوح واحد لكل طالب، وجلسة مجانية مكتملة واحدة لكل حساب مدى الحياة.
CREATE UNIQUE INDEX "guidance_intro_bookings_one_open" ON "guidance_intro_bookings"("userId") WHERE "status" = 'BOOKED';
CREATE UNIQUE INDEX "guidance_intro_bookings_one_completed" ON "guidance_intro_bookings"("userId") WHERE "status" = 'COMPLETED';

-- الموعد ربع ساعة بالضبط.
ALTER TABLE "guidance_intro_slots" ADD CONSTRAINT "guidance_intro_slots_fifteen_minutes"
  CHECK ("endAt" = "startAt" + INTERVAL '15 minutes');

-- النتيجة للجلسة المكتملة وحدها، والسبب جملة لا حرف.
ALTER TABLE "guidance_intro_bookings" ADD CONSTRAINT "guidance_intro_bookings_outcome_when_completed"
  CHECK ("outcome" IS NULL OR "status" = 'COMPLETED');
ALTER TABLE "guidance_intro_bookings" ADD CONSTRAINT "guidance_intro_bookings_reason_length"
  CHECK (char_length("reason") >= 10);
