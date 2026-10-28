import { describe, expect, it } from 'vitest';
import { loadState, percent, riskSummary, sessionCost } from './overview-rules';

describe('لوحة الإدارة', () => {
  it('حمل المرشد: ممتلئ عند السعة، وقريب من ٨٠٪', () => {
    expect(loadState(0, 5)).toBe('FREE');
    expect(loadState(3, 5)).toBe('FREE');
    expect(loadState(4, 5)).toBe('NEAR');
    expect(loadState(5, 5)).toBe('FULL');
    expect(loadState(6, 5)).toBe('FULL');
    expect(loadState(0, 0)).toBe('FULL');
  });

  it('النسبة بلا مقام غير مقاسة لا صفر', () => {
    expect(percent(0, 0)).toBeNull();
    expect(percent(0, 4)).toBe(0);
    expect(percent(3, 4)).toBe(75);
  });

  it('تكلفة الجلسات تقدير بأساس معلن، وبلا تكلفة ساعة لا تقدير', () => {
    expect(sessionCost(600, 0)).toBeNull();
    expect(sessionCost(0, 150)).toBe(0);
    expect(sessionCost(90, 150)).toBe(225);
    expect(sessionCost(50, 100)).toBe(83.33);
  });

  it('ملخّص التعثّر: المجموع وما يحتاج تدخّلاً والتوزيع بالنوع', () => {
    expect(riskSummary([])).toEqual({ open: 0, high: 0, byType: [] });
    expect(
      riskSummary([
        { type: 'INACTIVITY', severity: 'ATTENTION', count: 2 },
        { type: 'INACTIVITY', severity: 'HIGH', count: 1 },
        { type: 'PROJECT_LATE', severity: 'HIGH', count: 4 },
      ]),
    ).toEqual({ open: 7, high: 5, byType: [{ type: 'PROJECT_LATE', count: 4 }, { type: 'INACTIVITY', count: 3 }] });
  });
});
