import { describe, expect, it } from 'vitest';
import {
  evaluatePaymentAmount,
  formatMinorAsSar,
  sarToMinor,
  UNBOUNDED_AMOUNT_RULE,
  type PaymentAmountRule,
} from './payment-eligibility';

const TABBY_RULE: PaymentAmountRule = { minAmountMinor: 10_100, maxAmountMinor: null };

function eligibleAtSar(amount: number, rule = TABBY_RULE): boolean {
  const minor = sarToMinor(amount);
  return minor !== null && evaluatePaymentAmount(minor, rule).eligible;
}

describe('أهلية التقسيط بالمبلغ النهائي — جدول القبول', () => {
  it.each([
    [0, false],
    [39.99, false],
    [50, false],
    [99.99, false],
    [100, false],
    [100.99, false],
    [101, true],
    [101.01, true],
    [150, true],
    [1000, true],
  ])('%s ريال ⇒ مؤهَّل: %s', (amount, expected) => {
    expect(eligibleAtSar(amount)).toBe(expected);
  });

  it('١٥٠ ثم خصم إلى ٩٠ ⇒ غير مؤهَّل، وإزالة الخصم ⇒ مؤهَّل من جديد', () => {
    expect(eligibleAtSar(150)).toBe(true);
    expect(eligibleAtSar(90)).toBe(false);
    expect(eligibleAtSar(150)).toBe(true);
  });

  it('سبب الرفض تحت الحدّ صريح', () => {
    expect(evaluatePaymentAmount(10_099, TABBY_RULE)).toEqual({ eligible: false, reason: 'BELOW_MINIMUM' });
    expect(evaluatePaymentAmount(10_100, TABBY_RULE)).toEqual({ eligible: true });
  });

  it('الحدّ الأعلى (لبوابة مستقبلية) شامل ومستقل', () => {
    const rule = { minAmountMinor: 10_000, maxAmountMinor: 500_000 };
    expect(evaluatePaymentAmount(500_000, rule)).toEqual({ eligible: true });
    expect(evaluatePaymentAmount(500_001, rule)).toEqual({ eligible: false, reason: 'ABOVE_MAXIMUM' });
  });

  it('قاعدة بلا حدود (البطاقة) تقبل كل مبلغ صالح، ومنه الصفر', () => {
    expect(evaluatePaymentAmount(0, UNBOUNDED_AMOUNT_RULE)).toEqual({ eligible: true });
    expect(evaluatePaymentAmount(99, UNBOUNDED_AMOUNT_RULE)).toEqual({ eligible: true });
  });
});

describe('دقّة المبالغ — لا فاصلة عائمة في المقارنة', () => {
  it('ريالات ⇒ هللات بالضبط عند المنازل الحرجة', () => {
    expect(sarToMinor(100.99)).toBe(10_099);
    expect(sarToMinor(101)).toBe(10_100);
    expect(sarToMinor(0.1 + 0.2)).toBe(30);
    // ١٢٦٫٢٥ × ٠٫٨ = 100.99999999999999 في الثنائي — والمعروض ١٠١٫٠٠.
    expect(sarToMinor(126.25 * 0.8)).toBe(10_100);
  });

  it('المبلغ غير الصالح يُرفض لا يُقبل (fail closed)', () => {
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY, 1e21]) {
      expect(sarToMinor(bad)).toBeNull();
    }
    for (const bad of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER]) {
      expect(evaluatePaymentAmount(bad, TABBY_RULE)).toEqual({ eligible: false, reason: 'INVALID_AMOUNT' });
    }
  });

  it('حدٌّ تالف في الإعداد لا يفتح الوسيلة', () => {
    expect(evaluatePaymentAmount(50_000, { minAmountMinor: -5, maxAmountMinor: null })).toEqual({
      eligible: false,
      reason: 'INVALID_AMOUNT',
    });
    expect(evaluatePaymentAmount(50_000, { minAmountMinor: 10.5, maxAmountMinor: null }).eligible).toBe(false);
  });

  it('عرض الحدّ بالريال', () => {
    expect(formatMinorAsSar(10_100)).toBe('101');
    expect(formatMinorAsSar(10_150)).toBe('101.50');
    expect(formatMinorAsSar(10_105)).toBe('101.05');
  });
});
