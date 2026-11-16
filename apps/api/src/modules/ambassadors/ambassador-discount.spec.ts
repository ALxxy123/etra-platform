import { describe, expect, it } from 'vitest';
import { COUPON_SCOPE, COUPON_TYPE } from '@etra/constants';
import {
  computePersonalDiscount,
  findRejection,
  type DiscountableCoupon,
} from '../coupons/coupon-discount';
import { finalize, studentCut } from '../payments/checkout-pricing';
import {
  PERSONAL_DISCOUNT_ALPHABET,
  PERSONAL_DISCOUNT_PATTERN,
  UNLIMITED_USES,
  generatePersonalDiscountCode,
  personalDiscountStatus,
  usesLimit,
} from './ambassador-discount';

const coupon = (overrides: Partial<DiscountableCoupon> = {}): DiscountableCoupon => ({
  type: COUPON_TYPE.PERCENTAGE,
  value: 25,
  maxDiscount: null,
  minAmount: null,
  scope: COUPON_SCOPE.ALL,
  courseIds: [],
  maxRedemptions: null,
  maxPerUser: UNLIMITED_USES,
  redemptionCount: 0,
  startsAt: null,
  expiresAt: null,
  isActive: true,
  ...overrides,
});

describe('توليد كود السفير الشخصي', () => {
  it('بالشكل ETRA-AMB-XXXXXXXX ومن أبجدية بلا أحرف ملتبسة', () => {
    for (let i = 0; i < 200; i++) {
      const code = generatePersonalDiscountCode();
      expect(code).toMatch(PERSONAL_DISCOUNT_PATTERN);
      expect(code).toMatch(/^ETRA-AMB-[2-9A-HJKMNP-Z]{8}$/);
      // يقبله مخطط رموز الكوبونات القائم (أحرف لاتينية وأرقام و _ -).
      expect(code).toMatch(/^[A-Z0-9_-]{3,32}$/);
    }
    expect(PERSONAL_DISCOUNT_ALPHABET).not.toMatch(/[01ILO]/);
  });

  it('فريد عملياً: لا تكرار في عشرة آلاف كود', () => {
    const codes = new Set(Array.from({ length: 10_000 }, () => generatePersonalDiscountCode()));
    expect(codes.size).toBe(10_000);
  });

  it('يعتمد على المولّد العشوائي وحده — لا معرّف مستخدم ولا تسلسل', () => {
    const picks = [0, 1, 2, 3, 4, 5, 6, 7];
    let index = 0;
    const code = generatePersonalDiscountCode(() => picks[index++]!);
    expect(code).toBe(`ETRA-AMB-${PERSONAL_DISCOUNT_ALPHABET.slice(0, 8)}`);
  });

  it('حدّ الاستخدام: صفر يعني بلا حدّ', () => {
    expect(usesLimit(0)).toBe(UNLIMITED_USES);
    expect(usesLimit(3)).toBe(3);
    expect(usesLimit(2.9)).toBe(2);
  });
});

describe('حساب خصم السفير الشخصي', () => {
  it('٢٥٪ من سعر القائمة لمن لا خصم طالب له', () => {
    const cut = studentCut(400, 0);
    const discount = computePersonalDiscount(coupon(), { amount: cut.afterStudent, listAmount: cut.listPrice }, false);
    expect(discount).toBe(100);
    expect(finalize(cut, discount).total).toBe(300);
  });

  it('لا يُجمع مع خصم الطالب: الإجمالي ٢٥٪ من القائمة لا ٤٠٪', () => {
    // طالب موثَّق بخصم ٢٠٪: 400 → 320. الكوبون يكمل إلى ٢٥٪ من القائمة فقط.
    const cut = studentCut(400, 20);
    const discount = computePersonalDiscount(coupon(), { amount: cut.afterStudent, listAmount: cut.listPrice }, false);
    expect(discount).toBe(20);
    const breakdown = finalize(cut, discount);
    expect(breakdown.total).toBe(300);
    // الثابتة المالية: القائمة = خصم الطالب + خصم الكوبون + الإجمالي.
    expect(breakdown.studentDiscount + breakdown.couponDiscount + breakdown.total).toBe(400);
  });

  it('إن كان خصم الطالب أكبر من ٢٥٪ فحصّة الكوبون صفر والسعر لا يرتفع', () => {
    const cut = studentCut(400, 30);
    const discount = computePersonalDiscount(coupon(), { amount: cut.afterStudent, listAmount: cut.listPrice }, false);
    expect(discount).toBe(0);
    expect(finalize(cut, discount).total).toBe(280);
  });

  it('بتفعيل الجمع صراحةً يعود لسلوك الكوبونات العام (على ما بعد خصم الطالب)', () => {
    const cut = studentCut(400, 20);
    const discount = computePersonalDiscount(coupon(), { amount: cut.afterStudent, listAmount: cut.listPrice }, true);
    expect(discount).toBe(80);
    expect(finalize(cut, discount).total).toBe(240);
  });

  it('تقريب الهللات ولا مبلغ سالب', () => {
    const cut = studentCut(199.99, 0);
    const discount = computePersonalDiscount(coupon(), { amount: cut.afterStudent, listAmount: cut.listPrice }, false);
    expect(discount).toBe(50);
    expect(finalize(cut, discount).total).toBe(149.99);
    expect(computePersonalDiscount(coupon(), { amount: 0, listAmount: 0 }, false)).toBe(0);
    expect(computePersonalDiscount(coupon({ value: 100 }), { amount: 80, listAmount: 100 }, false)).toBe(80);
  });

  it('بلا سعر قائمة (مسار قديم) يُحسب على المبلغ نفسه', () => {
    expect(computePersonalDiscount(coupon(), { amount: 200 }, false)).toBe(50);
  });

  it('تغيير النسبة من المتصفّح مستحيل: النسبة من صفّ الكوبون وحده', () => {
    // الدالة لا تقبل نسبة من المنادي — تغيّر النتيجة يحتاج تغيير الكوبون نفسه.
    expect(computePersonalDiscount(coupon({ value: 25 }), { amount: 400, listAmount: 400 }, false)).toBe(100);
    expect(computePersonalDiscount(coupon({ value: 50 }), { amount: 400, listAmount: 400 }, false)).toBe(200);
  });
});

describe('أهلية الكود وحالته', () => {
  const now = new Date('2026-11-16T10:00:00Z');
  const base = {
    programEnabled: true,
    membershipActive: true,
    isActive: true,
    startsAt: null,
    expiresAt: null,
  };

  it('فعّال لعضوية نشطة', () => {
    expect(personalDiscountStatus(base, now)).toBe('ACTIVE');
  });
  it('يتوقف بإيقاف العضوية ويعود بإعادتها دون تعديل الكود', () => {
    expect(personalDiscountStatus({ ...base, membershipActive: false }, now)).toBe('MEMBERSHIP_INACTIVE');
    expect(personalDiscountStatus({ ...base, membershipActive: true }, now)).toBe('ACTIVE');
  });
  it('تعطيل الإدارة، الانتهاء، وإيقاف الميزة', () => {
    expect(personalDiscountStatus({ ...base, isActive: false }, now)).toBe('DISABLED');
    expect(personalDiscountStatus({ ...base, expiresAt: new Date('2026-11-16T09:59:59Z') }, now)).toBe('EXPIRED');
    expect(personalDiscountStatus({ ...base, startsAt: new Date('2026-12-01T00:00:00Z') }, now)).toBe('NOT_STARTED');
    expect(personalDiscountStatus({ ...base, programEnabled: false }, now)).toBe('PROGRAM_DISABLED');
  });

  it('حدّ مرات الاستخدام يُفرض بقواعد الكوبونات القائمة', () => {
    const limited = coupon({ maxPerUser: 2 });
    const context = { kind: 'course' as const, courseId: 'c1', amount: 400 };
    expect(findRejection(limited, context, 1, now)).toBeNull();
    expect(findRejection(limited, context, 2, now)).toBe('USER_LIMIT');
    expect(findRejection(coupon(), context, 999, now)).toBeNull();
    expect(findRejection(coupon({ isActive: false }), context, 0, now)).toBe('INACTIVE');
    expect(
      findRejection(coupon({ scope: COUPON_SCOPE.SPECIFIC_COURSES, courseIds: ['c2'] }), context, 0, now),
    ).toBe('SCOPE_MISMATCH');
  });
});
