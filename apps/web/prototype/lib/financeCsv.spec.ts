import { describe, expect, it } from 'vitest';
import { paymentsToCsv, type FinancePaymentRow } from './financeCsv';

const ROW: FinancePaymentRow = {
  id: 'p1',
  studentName: 'أحمد',
  courseTitle: 'معسكر الذكاء',
  amount: 330,
  currency: 'SAR',
  status: 'PAID',
  provider: 'OFFLINE',
  reference: 'TRF-1',
  paidAt: '2026-09-01T10:00:00.000Z',
};

describe('paymentsToCsv', () => {
  it('يكتب ترويسة وسطراً لكل دفعة', () => {
    const lines = paymentsToCsv([ROW]).trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('المبلغ');
    expect(lines[1]).toContain('330');
    expect(lines[1]).toContain('TRF-1');
  });

  it('يهرّب الفواصل وعلامات الاقتباس في النصوص', () => {
    // اسمٌ فيه فاصلة بلا تهريب يزيح كل الأعمدة بعده في إكسل، فيصير التقرير
    // المالي كذباً صامتاً لا خطأً ظاهراً.
    const csv = paymentsToCsv([
      { ...ROW, studentName: 'أحمد, "أبو علي"' },
    ]);
    expect(csv).toContain('"أحمد, ""أبو علي"""');
  });

  it('يهرّب سطراً جديداً داخل حقل', () => {
    const csv = paymentsToCsv([{ ...ROW, courseTitle: 'معسكر\nمكثّف' }]);
    expect(csv).toContain('"معسكر\nمكثّف"');
  });

  it('يبدأ بعلامة BOM ليقرأ إكسل العربية صحيحةً', () => {
    // بلا BOM يقرأ إكسل على ويندوز الملف بترميز النظام، فتصل الأسماء مشوّهة.
    expect(paymentsToCsv([]).charCodeAt(0)).toBe(0xfeff);
  });

  it('يكتب الترويسة ولو كان الدفتر فارغاً', () => {
    const lines = paymentsToCsv([]).trim().split('\n');
    expect(lines).toHaveLength(1);
  });

  it('يترك الحقول الفارغة فارغة لا "null"', () => {
    const csv = paymentsToCsv([{ ...ROW, reference: null, paidAt: null }]);
    expect(csv).not.toContain('null');
    expect(csv.trim().split('\n')[1]?.endsWith(',,')).toBe(true);
  });
});

it('neutralizes formulas in customer-controlled strings', () => {
  const csv = paymentsToCsv([{ id: '1', studentName: '=1+1', courseTitle: 'Course', amount: 20,
    currency: 'SAR', status: 'PAID', provider: 'OFFLINE', reference: null, paidAt: null }]);
  expect(csv).toContain("'=1+1");
});
