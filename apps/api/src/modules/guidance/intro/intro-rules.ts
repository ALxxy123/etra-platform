import type { GuidanceIntroStatus } from '@etra/validators';

/**
 * قواعد الجلسة التعريفية المجانية (§2.4 من الخطة) — دوال نقيّة، والوقت يُحقن.
 *
 * - جلسة مجانية **مكتملة** واحدة لكل حساب مدى الحياة، وحجز مفتوح واحد في كل لحظة.
 * - الإلغاء قبل `cancelHours` من الموعد لا يُحتسب. بعده «إلغاء متأخر».
 * - الإلغاء المتأخر والغياب يمنعان الحجز المجاني `cooldownDays` يوماً من وقوعهما.
 * - الحجز قبل الموعد بـ`minLeadHours` على الأقل — المضيف يحتاج وقتاً ليقرأ التقرير.
 */

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** الرياض UTC+3 على مدار السنة (لا توقيت صيفي). */
const RIYADH_OFFSET_MS = 3 * HOUR;

export interface IntroRuleSettings {
  cancelHours: number;
  cooldownDays: number;
  minLeadHours: number;
}

/**
 * سقف الحجوزات (بأي حالة) لكل حساب خلال ٣٠ يوماً — يمنع «احجز وألغِ في وقتك»
 * المتكرر الذي يحجب المواعيد عن غيره. حدٌّ لكل مستخدم لا لكل IP: طلاب شبكة
 * جامعية واحدة يتشاركون العنوان، وحدّ العنوان كان سيحجب بعضهم ببعض.
 */
export const MAX_BOOKINGS_PER_30_DAYS = 3;

export interface PastBooking {
  status: GuidanceIntroStatus;
  slotStartAt: Date;
  cancelledAt: Date | null;
  createdAt: Date;
}

export type IntroEligibility =
  | { ok: true }
  | { ok: false; reason: 'ALREADY_COMPLETED' | 'OPEN_BOOKING' | 'TOO_MANY_BOOKINGS' }
  | { ok: false; reason: 'COOLDOWN'; until: Date };

export function introEligibility(
  bookings: PastBooking[],
  now: Date,
  settings: Pick<IntroRuleSettings, 'cooldownDays'>,
): IntroEligibility {
  if (bookings.some((b) => b.status === 'COMPLETED')) return { ok: false, reason: 'ALREADY_COMPLETED' };
  if (bookings.some((b) => b.status === 'BOOKED')) return { ok: false, reason: 'OPEN_BOOKING' };

  // آخر «مخالفة»: الغياب يُحتسب من موعد الجلسة، والإلغاء المتأخر من وقت الإلغاء.
  const penalties = bookings
    .map((b) =>
      b.status === 'NO_SHOW' ? b.slotStartAt : b.status === 'LATE_CANCELLED' ? (b.cancelledAt ?? b.slotStartAt) : null,
    )
    .filter((d): d is Date => d !== null);
  if (penalties.length > 0) {
    const last = new Date(Math.max(...penalties.map((d) => d.getTime())));
    const until = new Date(last.getTime() + settings.cooldownDays * DAY);
    if (until > now) return { ok: false, reason: 'COOLDOWN', until };
  }
  const recent = bookings.filter((b) => now.getTime() - b.createdAt.getTime() < 30 * DAY).length;
  if (recent >= MAX_BOOKINGS_PER_30_DAYS) return { ok: false, reason: 'TOO_MANY_BOOKINGS' };
  return { ok: true };
}

/** الإلغاء في وقته أم متأخر — يحدّد أثره على الحجوزات المجانية التالية. */
export function classifyCancellation(
  slotStartAt: Date,
  now: Date,
  settings: Pick<IntroRuleSettings, 'cancelHours'>,
): 'CANCELLED' | 'LATE_CANCELLED' {
  return slotStartAt.getTime() - now.getTime() >= settings.cancelHours * HOUR ? 'CANCELLED' : 'LATE_CANCELLED';
}

export function isSlotBookable(
  slot: { startAt: Date; cancelledAt: Date | null },
  now: Date,
  settings: Pick<IntroRuleSettings, 'minLeadHours'>,
): boolean {
  return !slot.cancelledAt && slot.startAt.getTime() - now.getTime() >= settings.minLeadHours * HOUR;
}

/** النتيجة تُسجَّل بعد بدء الموعد فقط — لا «غاب» قبل أن يحين. */
export function canRecordOutcome(slotStartAt: Date, now: Date): boolean {
  return now.getTime() >= slotStartAt.getTime();
}

/** مفتاح يوم الرياض (YYYY-MM-DD) — الحدّ اليومي يُحسب بيوم الموعد في الرياض. */
export function riyadhDayKey(date: Date): string {
  return new Date(date.getTime() + RIYADH_OFFSET_MS).toISOString().slice(0, 10);
}

/** حدود يوم الرياض بتوقيت UTC: [بداية، نهاية). */
export function riyadhDayRange(dayKey: string): { from: Date; to: Date } {
  const from = new Date(new Date(`${dayKey}T00:00:00.000Z`).getTime() - RIYADH_OFFSET_MS);
  return { from, to: new Date(from.getTime() + DAY) };
}

/**
 * تداخل مواعيد المضيف: كل موعد جديد ربع ساعة، ولا يتقاطع مع قائم أو مع جديد
 * آخر في الدفعة نفسها. يعيد البدايات المتعارضة (بتوقيت ISO) لتُعرض على المرشد.
 */
export function overlappingStarts(
  newStarts: Date[],
  existing: { startAt: Date; endAt: Date }[],
  durationMinutes: number,
): string[] {
  const span = durationMinutes * 60 * 1000;
  const taken = existing.map((e) => ({ start: e.startAt.getTime(), end: e.endAt.getTime() }));
  const conflicts: string[] = [];
  for (const start of [...newStarts].sort((a, b) => a.getTime() - b.getTime())) {
    const s = start.getTime();
    const e = s + span;
    if (taken.some((t) => s < t.end && e > t.start)) {
      conflicts.push(start.toISOString());
      continue;
    }
    taken.push({ start: s, end: e });
  }
  return conflicts;
}
