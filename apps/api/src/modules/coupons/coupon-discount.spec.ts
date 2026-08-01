import { describe, expect, it } from 'vitest';
import {
  applyDiscount,
  computeDiscount,
  findRejection,
  roundSar,
  type DiscountableCoupon,
  type PurchaseContext,
} from './coupon-discount';

function coupon(overrides: Partial<DiscountableCoupon> = {}): DiscountableCoupon {
  return {
    type: 'PERCENTAGE',
    value: 10,
    maxDiscount: null,
    minAmount: null,
    scope: 'ALL',
    courseIds: [],
    maxRedemptions: null,
    maxPerUser: 1,
    redemptionCount: 0,
    startsAt: null,
    expiresAt: null,
    isActive: true,
    ...overrides,
  };
}

const courseBuy: PurchaseContext = {
  kind: 'course',
  courseId: 'course-1',
  amount: 499,
};
const subBuy: PurchaseContext = { kind: 'subscription', amount: 49 };

describe('computeDiscount', () => {
  it('يحسب النسبة المئوية بدقّة هللتين', () => {
    expect(computeDiscount(coupon({ value: 10 }), 499)).toBe(49.9);
    expect(computeDiscount(coupon({ value: 33 }), 99.99)).toBe(33);
  });

  it('يطبّق سقف الخصم على النِسَب', () => {
    const c = coupon({ value: 50, maxDiscount: 100 });
    expect(computeDiscount(c, 499)).toBe(100);
    expect(computeDiscount(c, 100)).toBe(50);
  });

  it('يخصم المبلغ الثابت كما هو', () => {
    expect(computeDiscount(coupon({ type: 'FIXED', value: 75 }), 499)).toBe(75);
  });

  it('لا يتجاوز الخصم قيمة الشراء — لا مبالغ سالبة', () => {
    const c = coupon({ type: 'FIXED', value: 1000 });
    expect(computeDiscount(c, 499)).toBe(499);
    expect(applyDiscount(c, 499).finalAmount).toBe(0);
  });

  it('خصم 100% يجعل المبلغ صفراً بالضبط', () => {
    const { discount, finalAmount } = applyDiscount(coupon({ value: 100 }), 49);
    expect(discount).toBe(49);
    expect(finalAmount).toBe(0);
  });

  it('لا يخصم من مبلغ صفري', () => {
    expect(computeDiscount(coupon({ type: 'FIXED', value: 50 }), 0)).toBe(0);
  });

  it('يتفادى تراكم خطأ الفاصلة العائمة', () => {
    // 0.1 + 0.2 لا يساوي 0.3 في IEEE-754؛ الفواتير لا تحتمل هذا
    expect(roundSar(0.1 + 0.2)).toBe(0.3);
    const { finalAmount } = applyDiscount(coupon({ value: 15 }), 33.33);
    expect(finalAmount).toBe(28.33);
    expect(Number.isInteger(finalAmount * 100)).toBe(true);
  });
});

describe('findRejection', () => {
  const now = new Date('2026-07-31T12:00:00.000Z');

  it('يقبل كوبوناً سليماً', () => {
    expect(findRejection(coupon(), courseBuy, 0, now)).toBeNull();
  });

  it('يرفض المعطّل', () => {
    expect(findRejection(coupon({ isActive: false }), courseBuy, 0, now)).toBe(
      'INACTIVE',
    );
  });

  it('يحترم نافذة السريان', () => {
    const future = new Date('2026-08-01T00:00:00.000Z');
    const past = new Date('2026-07-01T00:00:00.000Z');
    expect(findRejection(coupon({ startsAt: future }), courseBuy, 0, now)).toBe(
      'NOT_STARTED',
    );
    expect(findRejection(coupon({ expiresAt: past }), courseBuy, 0, now)).toBe(
      'EXPIRED',
    );
    // لحظة الانتهاء نفسها منتهية — لا خصم في الثانية الأخيرة
    expect(findRejection(coupon({ expiresAt: now }), courseBuy, 0, now)).toBe(
      'EXPIRED',
    );
  });

  it('يرفض عند استنفاد الحصة الكلية أو حصة المستخدم', () => {
    expect(
      findRejection(
        coupon({ maxRedemptions: 5, redemptionCount: 5 }),
        courseBuy,
        0,
        now,
      ),
    ).toBe('EXHAUSTED');
    expect(findRejection(coupon({ maxPerUser: 2 }), courseBuy, 2, now)).toBe(
      'USER_LIMIT',
    );
    expect(findRejection(coupon({ maxPerUser: 2 }), courseBuy, 1, now)).toBeNull();
  });

  it('يفرض النطاق', () => {
    expect(findRejection(coupon({ scope: 'COURSES' }), subBuy, 0, now)).toBe(
      'SCOPE_MISMATCH',
    );
    expect(
      findRejection(coupon({ scope: 'SUBSCRIPTIONS' }), courseBuy, 0, now),
    ).toBe('SCOPE_MISMATCH');
    expect(
      findRejection(coupon({ scope: 'SUBSCRIPTIONS' }), subBuy, 0, now),
    ).toBeNull();
  });

  it('يقصر «دورات بعينها» على قائمتها', () => {
    const c = coupon({ scope: 'SPECIFIC_COURSES', courseIds: ['course-9'] });
    expect(findRejection(c, courseBuy, 0, now)).toBe('SCOPE_MISMATCH');
    expect(
      findRejection(
        c,
        { kind: 'course', courseId: 'course-9', amount: 100 },
        0,
        now,
      ),
    ).toBeNull();
    // نطاق الدورات لا ينطبق على اشتراك مهما كانت القائمة
    expect(findRejection(c, subBuy, 0, now)).toBe('SCOPE_MISMATCH');
  });

  it('يرفض النطاق غير المعروف بدل منح خصم بالخطأ', () => {
    expect(findRejection(coupon({ scope: 'FUTURE_SCOPE' }), courseBuy, 0, now)).toBe(
      'SCOPE_MISMATCH',
    );
  });

  it('يفرض الحد الأدنى للمبلغ', () => {
    expect(findRejection(coupon({ minAmount: 500 }), courseBuy, 0, now)).toBe(
      'BELOW_MIN_AMOUNT',
    );
    expect(findRejection(coupon({ minAmount: 499 }), courseBuy, 0, now)).toBeNull();
  });
});
