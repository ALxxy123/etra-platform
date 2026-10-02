import { describe, expect, it } from 'vitest';
import {
  canRecordOutcome,
  classifyCancellation,
  introEligibility,
  isSlotBookable,
  overlappingStarts,
  riyadhDayKey,
  riyadhDayRange,
} from './intro-rules';

const NOW = new Date('2026-10-01T09:00:00.000Z');
const h = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
const d = (days: number) => h(days * 24);

describe('أهلية الحجز المجاني', () => {
  const settings = { cooldownDays: 30 };

  it('حساب جديد مؤهّل', () => {
    expect(introEligibility([], NOW, settings)).toEqual({ ok: true });
  });

  it('جلسة مكتملة واحدة مدى الحياة', () => {
    expect(introEligibility([{ status: 'COMPLETED', slotStartAt: d(-400), cancelledAt: null, createdAt: d(-100) }], NOW, settings)).toEqual({
      ok: false,
      reason: 'ALREADY_COMPLETED',
    });
  });

  it('حجز مفتوح يمنع حجزاً ثانياً', () => {
    expect(introEligibility([{ status: 'BOOKED', slotStartAt: d(2), cancelledAt: null, createdAt: d(-100) }], NOW, settings)).toMatchObject({
      reason: 'OPEN_BOOKING',
    });
  });

  it('الغياب يمنع الحجز ٣٠ يوماً من موعد الجلسة', () => {
    const result = introEligibility([{ status: 'NO_SHOW', slotStartAt: d(-10), cancelledAt: null, createdAt: d(-100) }], NOW, settings);
    expect(result).toEqual({ ok: false, reason: 'COOLDOWN', until: d(20) });
    expect(introEligibility([{ status: 'NO_SHOW', slotStartAt: d(-31), cancelledAt: null, createdAt: d(-100) }], NOW, settings)).toEqual({ ok: true });
  });

  it('الإلغاء المتأخر يمنع من وقت الإلغاء، وفي وقته لا يمنع شيئاً', () => {
    expect(
      introEligibility([{ status: 'LATE_CANCELLED', slotStartAt: d(1), cancelledAt: d(-2), createdAt: d(-100) }], NOW, settings),
    ).toEqual({ ok: false, reason: 'COOLDOWN', until: d(28) });
    expect(
      introEligibility(
        [
          { status: 'CANCELLED', slotStartAt: d(5), cancelledAt: d(-1), createdAt: d(-100) },
          { status: 'CANCELLED_BY_STAFF', slotStartAt: d(1), cancelledAt: d(-1), createdAt: d(-100) },
        ],
        NOW,
        settings,
      ),
    ).toEqual({ ok: true });
  });

  it('فترة التبريد من آخر مخالفة لا أولها', () => {
    const result = introEligibility(
      [
        { status: 'NO_SHOW', slotStartAt: d(-60), cancelledAt: null, createdAt: d(-100) },
        { status: 'NO_SHOW', slotStartAt: d(-5), cancelledAt: null, createdAt: d(-100) },
      ],
      NOW,
      settings,
    );
    expect(result).toMatchObject({ reason: 'COOLDOWN', until: d(25) });
  });
});

describe('سقف الحجوزات لكل حساب (لا لكل IP)', () => {
  const settings = { cooldownDays: 30 };
  const cancelled = (createdDaysAgo: number) => ({
    status: 'CANCELLED' as const,
    slotStartAt: d(5),
    cancelledAt: d(-createdDaysAgo + 1),
    createdAt: d(-createdDaysAgo),
  });

  it('ثلاثة حجوزات خلال ٣٠ يوماً — ولو أُلغيت في وقتها — تمنع الرابع', () => {
    expect(introEligibility([cancelled(2), cancelled(5), cancelled(9)], NOW, settings)).toEqual({
      ok: false,
      reason: 'TOO_MANY_BOOKINGS',
    });
  });

  it('الحجوزات الأقدم من ٣٠ يوماً لا تُحسب', () => {
    expect(introEligibility([cancelled(2), cancelled(5), cancelled(40)], NOW, settings)).toEqual({ ok: true });
  });
});

describe('تصنيف الإلغاء', () => {
  it('قبل ٢٤ ساعة أو أكثر ⇒ في وقته، وأقل ⇒ متأخر', () => {
    expect(classifyCancellation(h(24), NOW, { cancelHours: 24 })).toBe('CANCELLED');
    expect(classifyCancellation(h(23.9), NOW, { cancelHours: 24 })).toBe('LATE_CANCELLED');
  });
});

describe('الموعد والنتيجة', () => {
  it('الموعد يُحجز قبل مهلة الإعداد، ولا يُحجز الملغى', () => {
    expect(isSlotBookable({ startAt: h(3), cancelledAt: null }, NOW, { minLeadHours: 3 })).toBe(true);
    expect(isSlotBookable({ startAt: h(2), cancelledAt: null }, NOW, { minLeadHours: 3 })).toBe(false);
    expect(isSlotBookable({ startAt: h(10), cancelledAt: h(-1) }, NOW, { minLeadHours: 3 })).toBe(false);
  });

  it('لا تُسجَّل النتيجة قبل بدء الموعد', () => {
    expect(canRecordOutcome(h(1), NOW)).toBe(false);
    expect(canRecordOutcome(h(0), NOW)).toBe(true);
  });
});

describe('يوم الرياض', () => {
  it('الساعة ٢٢:٠٠ UTC تقع في اليوم التالي بالرياض', () => {
    expect(riyadhDayKey(new Date('2026-10-01T22:00:00.000Z'))).toBe('2026-10-02');
    expect(riyadhDayKey(new Date('2026-10-01T20:59:00.000Z'))).toBe('2026-10-01');
  });

  it('حدود اليوم بتوقيت UTC', () => {
    expect(riyadhDayRange('2026-10-02')).toEqual({
      from: new Date('2026-10-01T21:00:00.000Z'),
      to: new Date('2026-10-02T21:00:00.000Z'),
    });
  });
});

describe('تداخل مواعيد المضيف', () => {
  const at = (iso: string) => new Date(iso);

  it('يرفض المتقاطع مع قائم ومع جديد في الدفعة نفسها، ويقبل المتلاصق', () => {
    const existing = [{ startAt: at('2026-10-05T07:00:00Z'), endAt: at('2026-10-05T07:15:00Z') }];
    const conflicts = overlappingStarts(
      [at('2026-10-05T07:10:00Z'), at('2026-10-05T07:15:00Z'), at('2026-10-05T07:20:00Z'), at('2026-10-05T08:00:00Z')],
      existing,
      15,
    );
    expect(conflicts).toEqual(['2026-10-05T07:10:00.000Z', '2026-10-05T07:20:00.000Z']);
  });
});
