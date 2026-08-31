import { describe, expect, it } from 'vitest';
import { expiryFrom, isStudentActive } from './student-status';

const NOW = new Date('2026-08-31T12:00:00.000Z');

describe('isStudentActive', () => {
  it('موثَّق وصلاحيته قائمة', () => {
    expect(
      isStudentActive(
        {
          studentVerifiedAt: new Date('2026-01-01'),
          studentVerifiedUntil: new Date('2027-01-01'),
        },
        NOW,
      ),
    ).toBe(true);
  });

  it('انتهت صلاحيته فلا خصم — الطالب يتخرّج', () => {
    expect(
      isStudentActive(
        {
          studentVerifiedAt: new Date('2025-01-01'),
          studentVerifiedUntil: new Date('2026-01-01'),
        },
        NOW,
      ),
    ).toBe(false);
  });

  it('لحظة الانتهاء نفسها ليست سارية', () => {
    // `>` لا `>=`: الصلاحية تنتهي عند الطابع لا بعده.
    expect(
      isStudentActive(
        { studentVerifiedAt: new Date('2026-01-01'), studentVerifiedUntil: NOW },
        NOW,
      ),
    ).toBe(false);
  });

  it('غير موثَّق أصلاً', () => {
    expect(
      isStudentActive(
        { studentVerifiedAt: null, studentVerifiedUntil: null },
        NOW,
      ),
    ).toBe(false);
  });

  it('توثيق بلا تاريخ انتهاء يُعدّ غير سارٍ لا سارياً للأبد', () => {
    // بيانات ناقصة، ومنح خصم عليها خطأ في الجانب المكلف.
    expect(
      isStudentActive(
        { studentVerifiedAt: new Date('2026-01-01'), studentVerifiedUntil: null },
        NOW,
      ),
    ).toBe(false);
  });

  it('تاريخ انتهاء بلا توثيق لا يكفي', () => {
    expect(
      isStudentActive(
        { studentVerifiedAt: null, studentVerifiedUntil: new Date('2027-01-01') },
        NOW,
      ),
    ).toBe(false);
  });

  it('مستخدم غائب أو عدمي لا يكسر الحساب', () => {
    expect(isStudentActive(null, NOW)).toBe(false);
    expect(isStudentActive(undefined, NOW)).toBe(false);
  });
});

describe('expiryFrom', () => {
  it('يضيف الأشهر المطلوبة', () => {
    const expiry = expiryFrom(new Date('2026-08-31T00:00:00.000Z'), 12);
    expect(expiry.getUTCFullYear()).toBe(2027);
  });

  it('التوثيق الجديد ساري المفعول فوراً', () => {
    const now = new Date('2026-08-31T12:00:00.000Z');
    expect(
      isStudentActive(
        { studentVerifiedAt: now, studentVerifiedUntil: expiryFrom(now, 12) },
        now,
      ),
    ).toBe(true);
  });
});
