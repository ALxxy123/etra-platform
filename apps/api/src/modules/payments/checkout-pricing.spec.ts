import { describe, expect, it } from 'vitest';
import { COUPON_SCOPE, COUPON_TYPE } from '@etra/constants';
import type { DiscountableCoupon } from '../coupons/coupon-discount';
import { buildBreakdown } from './checkout-pricing';

/**
 * اختبارات الحساب الوحيد للمبلغ المستحق.
 *
 * الحالات الحدّية هنا هي بالضبط ما ينكسر بصمت في الإنتاج: التقريب إلى الهللة،
 * وتراكم خصمين، وسقف الكوبون بعد خصم الطالب. الدالة خالصة فكلّها قابل للاختبار
 * مباشرةً بلا قاعدة بيانات.
 */

function coupon(overrides: Partial<DiscountableCoupon> = {}): DiscountableCoupon {
  return {
    type: COUPON_TYPE.PERCENTAGE,
    value: 10,
    maxDiscount: null,
    minAmount: null,
    scope: COUPON_SCOPE.ALL,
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

describe('buildBreakdown', () => {
  it('بلا خصم طالب ولا كوبون: الإجمالي هو سعر القائمة', () => {
    const b = buildBreakdown({ listPrice: 199, studentPct: null, coupon: null });
    expect(b.total).toBe(199);
    expect(b.studentDiscount).toBe(0);
    expect(b.couponDiscount).toBe(0);
    expect(b.afterStudent).toBe(199);
  });

  it('studentPct عدمية تُنتج نفس أرقام ما قبل الميزة تماماً', () => {
    // هذا ما يجعل إدخال الدالة تغييراً بلا أثر: كل نداء اليوم يمرّر null.
    const withCoupon = buildBreakdown({
      listPrice: 500,
      studentPct: null,
      coupon: coupon({ value: 20 }),
    });
    expect(withCoupon.couponDiscount).toBe(100);
    expect(withCoupon.total).toBe(400);
  });

  it('خصم الطالب وحده يُطبَّق على سعر القائمة', () => {
    const b = buildBreakdown({ listPrice: 300, studentPct: 20, coupon: null });
    expect(b.studentDiscount).toBe(60);
    expect(b.total).toBe(240);
  });

  it('الكوبون يُحسب على المبلغ بعد خصم الطالب لا على سعر القائمة', () => {
    // ٤٠٠ ⇒ خصم طالب ٢٠٪ = ٨٠ ⇒ ٣٢٠ ⇒ كوبون ١٠٪ من ٣٢٠ = ٣٢ (لا ٤٠) ⇒ ٢٨٨
    const b = buildBreakdown({
      listPrice: 400,
      studentPct: 20,
      coupon: coupon({ value: 10 }),
    });
    expect(b.studentDiscount).toBe(80);
    expect(b.afterStudent).toBe(320);
    expect(b.couponDiscount).toBe(32);
    expect(b.total).toBe(288);
  });

  it('سقف الكوبون maxDiscount يُقاس على المبلغ بعد خصم الطالب — سلوك جديد مقصود', () => {
    // كوبون ٥٠٪ بسقف ٥٠: على ٤٠٠ كان سيبلغ السقف، وعلى ٣٢٠ يبلغه أيضاً.
    // المهم أن السقف لا يُتجاوز مهما كان الأساس.
    const b = buildBreakdown({
      listPrice: 400,
      studentPct: 20,
      coupon: coupon({ value: 50, maxDiscount: 50 }),
    });
    expect(b.couponDiscount).toBe(50);
    expect(b.total).toBe(270);
  });

  it('كوبون بمبلغ ثابت أكبر من المتبقي لا يُنتج إجمالياً سالباً', () => {
    const b = buildBreakdown({
      listPrice: 100,
      studentPct: 20,
      coupon: coupon({ type: COUPON_TYPE.FIXED, value: 500 }),
    });
    expect(b.afterStudent).toBe(80);
    expect(b.couponDiscount).toBe(80);
    expect(b.total).toBe(0);
  });

  it('كوبون ١٠٠٪ بعد خصم الطالب يُنتج شراءً مجانياً', () => {
    const b = buildBreakdown({
      listPrice: 250,
      studentPct: 20,
      coupon: coupon({ value: 100 }),
    });
    expect(b.total).toBe(0);
  });

  it('يقرّب إلى هللتين فلا تتراكم أخطاء الفاصلة العائمة', () => {
    // ٣٣٫٣٣ × ٢٠٪ = ٦٫٦٦٦ ⇒ ٦٫٦٧
    const b = buildBreakdown({ listPrice: 33.33, studentPct: 20, coupon: null });
    expect(b.studentDiscount).toBe(6.67);
    expect(b.afterStudent).toBe(26.66);
    expect(Number.isInteger(b.total * 100)).toBe(true);
  });

  it('سعر صفري لا يُنتج خصماً ولا مبلغاً سالباً', () => {
    const b = buildBreakdown({
      listPrice: 0,
      studentPct: 20,
      coupon: coupon({ type: COUPON_TYPE.FIXED, value: 50 }),
    });
    expect(b.studentDiscount).toBe(0);
    expect(b.couponDiscount).toBe(0);
    expect(b.total).toBe(0);
  });

  it('نسبة خارج النطاق تُقصّ بدل أن تُنتج مبلغاً سالباً', () => {
    // الإعداد مقيَّد بـzod، لكن الدالة الخالصة لا تفترض حسن نيّة مُناديها.
    expect(buildBreakdown({ listPrice: 100, studentPct: 500, coupon: null }).total).toBe(0);
    expect(buildBreakdown({ listPrice: 100, studentPct: -50, coupon: null }).total).toBe(100);
  });

  it('سعر سالب يُعامل كصفر', () => {
    const b = buildBreakdown({ listPrice: -10, studentPct: 20, coupon: null });
    expect(b.listPrice).toBe(0);
    expect(b.total).toBe(0);
  });

  it('خصم ١٠٠٪ للطالب يجعل الكوبون بلا أثر ولا يكسر الحساب', () => {
    const b = buildBreakdown({
      listPrice: 199,
      studentPct: 100,
      coupon: coupon({ value: 50 }),
    });
    expect(b.afterStudent).toBe(0);
    expect(b.couponDiscount).toBe(0);
    expect(b.total).toBe(0);
  });

  it('مجموع الخصمين مع الإجمالي يساوي سعر القائمة دائماً', () => {
    // الثابتة التي تعتمد عليها الفاتورة: subtotal − discounts = total
    for (const price of [99, 149.5, 33.33, 1000]) {
      for (const pct of [0, 10, 20, 50]) {
        const b = buildBreakdown({
          listPrice: price,
          studentPct: pct,
          coupon: coupon({ value: 15 }),
        });
        const sum = b.studentDiscount + b.couponDiscount + b.total;
        expect(Math.abs(sum - b.listPrice)).toBeLessThan(0.02);
      }
    }
  });
});
