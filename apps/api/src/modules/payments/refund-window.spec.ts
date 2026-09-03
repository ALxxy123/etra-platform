import { describe, expect, it } from 'vitest';
import { REFUND_WINDOW_DAYS } from '@etra/constants';
import { daysSincePayment, isWithinRefundWindow } from './refund-window';

const NOW = new Date('2026-09-10T12:00:00.000Z');
const daysBefore = (n: number, hours = 0) =>
  new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000 - hours * 60 * 60 * 1000);

describe('مهلة الاسترداد', () => {
  it('المهلة ثلاثة أيام — النصّ القانوني يعِد بها', () => {
    expect(REFUND_WINDOW_DAYS).toBe(3);
  });

  describe('daysSincePayment', () => {
    it('يحسب الأيام الكاملة المنقضية', () => {
      expect(daysSincePayment(daysBefore(0), NOW)).toBe(0);
      expect(daysSincePayment(daysBefore(1), NOW)).toBe(1);
      expect(daysSincePayment(daysBefore(5), NOW)).toBe(5);
    });

    it('يكسر لأسفل — يومان وعشرون ساعة يومان لا ثلاثة', () => {
      expect(daysSincePayment(daysBefore(2, 20), NOW)).toBe(2);
    });

    it('يُرجع null بلا تاريخ سداد بدل ادّعاء «اليوم»', () => {
      expect(daysSincePayment(null, NOW)).toBeNull();
      expect(daysSincePayment(undefined, NOW)).toBeNull();
    });
  });

  describe('isWithinRefundWindow', () => {
    it('السداد اليوم أو أمس داخل المهلة', () => {
      expect(isWithinRefundWindow(daysBefore(0), NOW)).toBe(true);
      expect(isWithinRefundWindow(daysBefore(1), NOW)).toBe(true);
    });

    it('اليوم الثالث ناقصَ ساعة داخل المهلة — الحدّ يُحسب باليوم الكامل', () => {
      expect(isWithinRefundWindow(daysBefore(2, 23), NOW)).toBe(true);
    });

    it('ثلاثة أيام كاملة خارج المهلة', () => {
      expect(isWithinRefundWindow(daysBefore(3), NOW)).toBe(false);
      expect(isWithinRefundWindow(daysBefore(30), NOW)).toBe(false);
    });

    it('دفعة بلا تاريخ سداد خارج المهلة — لا تُثبت أنها داخلها', () => {
      expect(isWithinRefundWindow(null, NOW)).toBe(false);
    });

    it('تاريخ سداد في المستقبل داخل المهلة — لا يُرفض ما سُدّد للتوّ', () => {
      const future = new Date(NOW.getTime() + 60 * 60 * 1000);
      expect(isWithinRefundWindow(future, NOW)).toBe(true);
    });
  });
});
