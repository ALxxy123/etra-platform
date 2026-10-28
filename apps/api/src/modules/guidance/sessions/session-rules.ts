import {
  guidanceEntitlementListSchema,
  type GuidanceEnrollmentStatus,
  type GuidanceSessionPurpose,
} from '@etra/validators';

/** مدة الجلسة الافتراضية حين لا تحدّدها الباقة (§09–§11: ٣٠ دقيقة مقترحة). */
export const DEFAULT_SESSION_MINUTES = 30;

/** الاشتراك الذي يُحجز له: بعد التعيين، وقبل الإيقاف أو الانتهاء. */
export const BOOKABLE_ENROLLMENT_STATUSES = ['DIAGNOSIS', 'ACTIVE'] as const satisfies readonly GuidanceEnrollmentStatus[];

/** أطول جلسة تسمح بها لقطة الباقة (`mentor.session_minutes`). */
export function sessionMinutesLimit(snapshot: unknown): number {
  const parsed = guidanceEntitlementListSchema.safeParse(snapshot);
  const limit = parsed.success ? parsed.data.find((e) => e.key === 'mentor.session_minutes')?.value : undefined;
  return limit && limit > 0 ? limit : DEFAULT_SESSION_MINUTES;
}

/** التشخيص أولاً (§05: الخطوة ٦)، ثم المتابعة. */
export function purposeFor(status: GuidanceEnrollmentStatus, diagnosisDone: boolean): GuidanceSessionPurpose {
  return status === 'DIAGNOSIS' && !diagnosisDone ? 'DIAGNOSIS' : 'FOLLOW_UP';
}

const HOUR = 3_600_000;

/** إلغاء الطالب: قبل المهلة يعود الرصيد، وبعدها إلغاء متأخر يُستهلك (§31). */
export function classifyStudentCancel(startAt: Date, now: Date, cancelHours: number): 'CANCELLED' | 'LATE_CANCELLED' {
  return startAt.getTime() - now.getTime() >= cancelHours * HOUR ? 'CANCELLED' : 'LATE_CANCELLED';
}

/** إعادة الجدولة بلا استهلاك قبل المهلة نفسها فقط. */
export function canReschedule(startAt: Date, now: Date, cancelHours: number): boolean {
  return classifyStudentCancel(startAt, now, cancelHours) === 'CANCELLED';
}

export function isSlotBookable(
  slot: { startAt: Date; cancelledAt: Date | null },
  now: Date,
  minLeadHours: number,
): boolean {
  return !slot.cancelledAt && slot.startAt.getTime() >= now.getTime() + minLeadHours * HOUR;
}

/**
 * متى يُسجَّل المآل: الاكتمال بعد بدء الجلسة، وغياب الطالب بعد مهلة الحضور —
 * لا قبلها، فلا يُستهلك رصيد طالب تأخّر دقائق.
 */
export function outcomeTooEarly(
  outcome: 'COMPLETED' | 'STUDENT_NO_SHOW',
  startAt: Date,
  now: Date,
  graceMinutes: number,
): boolean {
  const opensAt = startAt.getTime() + (outcome === 'STUDENT_NO_SHOW' ? graceMinutes * 60_000 : 0);
  return now.getTime() < opensAt;
}

/** بدايات تتداخل فيها مدد بطول `minutes` — داخل الطلب نفسه. */
export function overlapsWithin(starts: Date[], minutes: number): boolean {
  const sorted = [...starts].map((d) => d.getTime()).sort((a, b) => a - b);
  return sorted.some((t, i) => i > 0 && t - sorted[i - 1]! < minutes * 60_000);
}
