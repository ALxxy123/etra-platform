import type { GuidanceIntroOutcome, GuidanceIntroStatus } from '@etra/validators';

export const GUIDANCE_INTRO_REPOSITORY = Symbol('GUIDANCE_INTRO_REPOSITORY');

export interface IntroSlotRecord {
  id: string;
  hostId: string;
  hostName: string;
  startAt: Date;
  endAt: Date;
  meetingUrl: string;
  cancelledAt: Date | null;
}

export interface IntroBookingRecord {
  id: string;
  slotId: string;
  userId: string;
  status: GuidanceIntroStatus;
  reason: string;
  outcome: GuidanceIntroOutcome | null;
  outcomeNotes: string | null;
  cancelledAt: Date | null;
  markedAt: Date | null;
  createdAt: Date;
  slot: IntroSlotRecord;
  student: { id: string; fullName: string; email: string };
}

export type BookResult =
  | { ok: true; booking: IntroBookingRecord }
  | { ok: false; reason: 'SLOT_UNAVAILABLE' | 'SLOT_TAKEN' | 'DAILY_CAP' | 'CONFLICT' };

/** كتابة مشروطة بحالة الحجز — «not_booked» تعني أنه لم يعد محجوزاً (تعارض). */
export type BookingWrite = 'ok' | 'not_booked';

export interface GuidanceIntroRepository {
  listOpenSlots(from: Date, to: Date): Promise<IntroSlotRecord[]>;
  findSlot(id: string): Promise<IntroSlotRecord | null>;
  /**
   * ينشئ مواعيد المضيف تحت قفل استشاري باسمه، بعد فحص التداخل مع القائم. يعيد
   * البدايات المتعارضة بدل الإنشاء إن وُجدت (لا يُنشأ شيء من الدفعة حينها).
   */
  createSlots(
    hostId: string,
    createdById: string,
    starts: Date[],
    meetingUrl: string,
    durationMinutes: number,
  ): Promise<{ created: IntroSlotRecord[]; conflicts: string[] }>;
  /** يلغي الموعد، ويحوّل حجزه المفتوح (إن وُجد) إلى «ألغاه الفريق». */
  cancelSlot(id: string, actorId: string, reason: string): Promise<'ok' | 'already_cancelled'>;
  listStaffSlots(hostId: string | null, from: Date, to: Date): Promise<(IntroSlotRecord & { bookings: IntroBookingRecord[] })[]>;

  bookingsForUser(userId: string): Promise<IntroBookingRecord[]>;
  findBooking(id: string): Promise<IntroBookingRecord | null>;
  /**
   * الحجز في معاملة: قفل يوم الرياض (الحدّ اليومي) ثم صفّ الموعد، ثم الإدراج.
   * الفهارس الجزئية تحسم ما يسبق الفحص (حجز مزدوج، حجز مفتوح ثانٍ).
   */
  book(input: {
    userId: string;
    slotId: string;
    reason: string;
    dailyCap: number;
    dayFrom: Date;
    dayTo: Date;
    minStart: Date;
  }): Promise<BookResult>;
  cancelBooking(id: string, status: 'CANCELLED' | 'LATE_CANCELLED'): Promise<BookingWrite>;
  recordOutcome(
    id: string,
    data: { status: 'COMPLETED' | 'NO_SHOW'; outcome: GuidanceIntroOutcome | null; notes: string | null; markedById: string },
  ): Promise<BookingWrite>;
  /** آخر تقرير مجاني للطالب — ليقرأه المضيف قبل الجلسة. */
  latestBriefFor(userId: string): Promise<{ attemptId: string; createdAt: Date; brief: unknown } | null>;
}
