import { describe, expect, it } from 'vitest';
import {
  availableBalance,
  isPeriodSettled,
  nextTier,
  normalizeAmbassadorCode,
  normalizeSaudiIban,
  periodSettlesAt,
  riyadhPeriod,
  tierAmount,
} from './ambassador-program';
import { maskBuyerName } from './ambassadors.service';

const TIERS = [
  { minSales: 10, amount: 150 },
  { minSales: 5, amount: 75 },
  { minSales: 30, amount: 450 },
  { minSales: 20, amount: 300 },
];

describe('شرائح عمولة السفير', () => {
  it('تطابق الجدول المعتمد عند كل حدّ', () => {
    const cases: Array<[number, number]> = [
      [0, 0],
      [4, 0],
      [5, 75],
      [9, 75],
      [10, 150],
      [19, 150],
      [20, 300],
      [29, 300],
      [30, 450],
      [120, 450],
    ];
    for (const [sales, amount] of cases)
      expect(tierAmount(sales, TIERS)).toBe(amount);
  });

  it('تحسب ما بقي للشريحة التالية، ولا تالية بعد الأخيرة', () => {
    expect(nextTier(3, TIERS)).toEqual({
      tier: { minSales: 5, amount: 75 },
      remaining: 2,
    });
    expect(nextTier(12, TIERS)?.remaining).toBe(8);
    expect(nextTier(30, TIERS)).toBeNull();
  });

  it('تُسقط الشريحة المعطّلة بمبلغ صفر', () => {
    expect(
      tierAmount(6, [
        { minSales: 5, amount: 0 },
        { minSales: 10, amount: 150 },
      ]),
    ).toBe(0);
  });
});

describe('الشهر بتوقيت الرياض', () => {
  it('عملية ١١ مساءً بتوقيت الرياض في آخر يوم تبقى لشهرها', () => {
    // ٣١ أكتوبر ٢٣:٣٠ الرياض = ٢٠:٣٠ UTC
    expect(riyadhPeriod(new Date('2026-10-31T20:30:00Z'))).toBe('2026-10');
    // ١ نوفمبر ٠٠:٣٠ الرياض = ٣١ أكتوبر ٢١:٣٠ UTC
    expect(riyadhPeriod(new Date('2026-10-31T21:30:00Z'))).toBe('2026-11');
  });

  it('يستحق الشهر بعد نهايته بمهلة الاسترداد', () => {
    // نهاية أكتوبر بتوقيت الرياض = ٣١ أكتوبر ٢١:٠٠ UTC، +٣ أيام
    expect(periodSettlesAt('2026-10', 3).toISOString()).toBe(
      '2026-11-03T21:00:00.000Z',
    );
    expect(
      isPeriodSettled('2026-10', 3, new Date('2026-11-03T20:59:59Z')),
    ).toBe(false);
    expect(
      isPeriodSettled('2026-10', 3, new Date('2026-11-03T21:00:00Z')),
    ).toBe(true);
    expect(periodSettlesAt('2026-12', 3).toISOString()).toBe(
      '2027-01-03T21:00:00.000Z',
    );
  });
});

describe('الرصيد والمدخلات', () => {
  it('الطلب المعلّق يحجز مبلغه والمرفوض يعيده', () => {
    expect(
      availableBalance(450, [
        { amount: 150, status: 'PAID' },
        { amount: 75, status: 'PENDING' },
        { amount: 300, status: 'FAILED' },
      ]),
    ).toBe(225);
    expect(availableBalance(75, [{ amount: 150, status: 'PAID' }])).toBe(0);
  });

  it('يقبل الآيبان السعودي بمسافات ويرفض غيره', () => {
    expect(normalizeSaudiIban('sa03 8000 0000 6080 1016 7519')).toBe(
      'SA0380000000608010167519',
    );
    expect(normalizeSaudiIban('SA12')).toBeNull();
    expect(normalizeSaudiIban('GB29NWBK60161331926819')).toBeNull();
    expect(normalizeSaudiIban('SA0000000000000000000000')).toBeNull();
    expect(normalizeSaudiIban('SA0480000000608010167519')).toBeNull();
  });

  it('يوحّد رمز السفير ويرفض ما ليس رمزاً', () => {
    expect(normalizeAmbassadorCode(' etra1a2b3c ')).toBe('ETRA1A2B3C');
    expect(normalizeAmbassadorCode('<script>')).toBeNull();
    expect(normalizeAmbassadorCode(42)).toBeNull();
  });

  it('يقنّع اسم المشتري', () => {
    expect(maskBuyerName('سارة عبدالله المطيري')).toBe('سارة م.');
    expect(maskBuyerName('خالد')).toBe('خالد');
    expect(maskBuyerName(null)).toBe('مشترٍ');
  });
});
