import { ConflictException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  ACCESS_POLICY_VERSION,
  addTwoSaudiCalendarMonths,
  assertScheduleFitsAccess,
  assertWithinActiveAccess,
  enrollmentAccessWindow,
  hasAccessExpired,
  needsAccessWindow,
  scheduleExceedsAccess,
} from './enrollment-access-policy';
import { isActiveEnrollment } from './enrollment-active';

describe('شهران تقويميان بتوقيت الرياض', () => {
  it.each([
    // ١ يناير ٠٠:١٥ الرياض ← ١ مارس ٠٠:١٥ (لا ٦٠ يوماً = ٢ مارس في السنة الكبيسة)
    ['2023-12-31T21:15:00.000Z', '2024-02-29T21:15:00.000Z'],
    // ٣١ ديسمبر الرياض ← ٢٨ فبراير في سنة غير كبيسة (قصّ لا فيض)
    ['2024-12-30T22:15:00.000Z', '2025-02-27T22:15:00.000Z'],
    // ٣١ يوليو ← ٣٠ سبتمبر
    ['2024-07-31T10:00:00.000Z', '2024-09-30T10:00:00.000Z'],
    // ٣١ ديسمبر ٢٠٢٣ الرياض ← ٢٩ فبراير ٢٠٢٤ (كبيسة)
    ['2023-12-30T22:00:00.000Z', '2024-02-28T22:00:00.000Z'],
    // ١٠ سبتمبر ← ١٠ نوفمبر: المثال المعلن للمستخدم
    ['2026-09-10T09:00:00.000Z', '2026-11-10T09:00:00.000Z'],
  ])('%s ← %s', (activation, expiry) => {
    expect(addTwoSaudiCalendarMonths(new Date(activation)).toISOString()).toBe(
      expiry,
    );
  });

  it('يعبر حدّ السنة بتوقيت الرياض لا UTC', () => {
    // ٢٠٢٦-١١-٣٠ ٢٢:٠٠ UTC = ١ ديسمبر ٠١:٠٠ الرياض ← ١ فبراير ٢٠٢٧
    expect(
      addTwoSaudiCalendarMonths(new Date('2026-11-30T22:00:00.000Z')).toISOString(),
    ).toBe('2027-01-31T22:00:00.000Z');
  });
});

describe('enrollmentAccessWindow', () => {
  const activation = new Date('2026-01-01T00:00:00Z');

  it('المباشر يبدأ من بدء المعسكر إن كان بعد التفعيل', () => {
    const window = enrollmentAccessWindow(
      { deliveryMode: 'LIVE', startsAt: new Date('2026-02-01T00:00:00Z') },
      activation,
    );
    expect(window.accessStartsAt.toISOString()).toBe('2026-02-01T00:00:00.000Z');
    expect(window.accessPolicyVersion).toBe(ACCESS_POLICY_VERSION);
  });

  it('المباشر الذي بدأ يبدأ من التفعيل', () => {
    expect(
      enrollmentAccessWindow(
        { deliveryMode: 'LIVE', startsAt: new Date('2025-02-01T00:00:00Z') },
        activation,
      ).accessStartsAt,
    ).toEqual(activation);
  });

  it('المسجّل يبدأ من التفعيل ولو كان للمعسكر تاريخ بدء لاحق', () => {
    expect(
      enrollmentAccessWindow(
        { deliveryMode: 'RECORDED', startsAt: new Date('2027-02-01T00:00:00Z') },
        activation,
      ).accessStartsAt,
    ).toEqual(activation);
  });

  it('لا ترمي أبداً — التسوية تستدعيها بعد أخذ المال', () => {
    expect(() =>
      enrollmentAccessWindow(
        {
          deliveryMode: 'LIVE',
          startsAt: new Date('2026-01-01'),
          endsAt: new Date('2027-01-01'),
        },
        activation,
      ),
    ).not.toThrow();
  });

  it('لا تشارك كائن التاريخ مع الدورة', () => {
    const startsAt = new Date('2026-02-01T00:00:00Z');
    const window = enrollmentAccessWindow({ deliveryMode: 'LIVE', startsAt }, activation);
    window.accessStartsAt.setUTCFullYear(2030);
    expect(startsAt.toISOString()).toBe('2026-02-01T00:00:00.000Z');
  });
});

describe('تعارض الجدول مع مدة الوصول', () => {
  const live = {
    deliveryMode: 'LIVE',
    startsAt: new Date('2026-01-01T00:00:00Z'),
  };
  const before = new Date('2025-12-01T00:00:00Z');

  it('يرفض جدولاً مباشراً يمتد بعد الشهرين', () => {
    const course = { ...live, endsAt: new Date('2026-04-01T00:00:00Z') };
    expect(scheduleExceedsAccess(course, before)).toBe(true);
    expect(() => assertScheduleFitsAccess(course, before)).toThrow(ConflictException);
  });

  it('يقبل نهاية عند حدّ الشهرين تماماً', () => {
    const course = { ...live, endsAt: addTwoSaudiCalendarMonths(live.startsAt) };
    expect(() => assertScheduleFitsAccess(course, before)).not.toThrow();
  });

  it('المسجّل والمعسكر بلا نهاية لا يُقيَّدان', () => {
    expect(
      scheduleExceedsAccess({ deliveryMode: 'RECORDED', endsAt: new Date('2030-01-01') }, before),
    ).toBe(false);
    expect(scheduleExceedsAccess(live, before)).toBe(false);
  });

  it('assertWithinActiveAccess يرفض ما بعد أقرب انتهاء ويقبل الحدّ نفسه', () => {
    const expiry = new Date('2026-03-10T10:00:00Z');
    expect(() => assertWithinActiveAccess(new Date(expiry.getTime() + 1), expiry)).toThrow(
      ConflictException,
    );
    expect(() => assertWithinActiveAccess(expiry, expiry)).not.toThrow();
    expect(() => assertWithinActiveAccess(new Date('2099-01-01'), null)).not.toThrow();
  });
});

describe('حدود التسجيل', () => {
  it('يُحجب عند لحظة الانتهاء نفسها، والمكتمل ليس وصولاً دائماً', () => {
    const expiresAt = new Date('2026-03-01');
    expect(isActiveEnrollment({ status: 'COMPLETED', expiresAt }, new Date(expiresAt.getTime() - 1))).toBe(true);
    expect(isActiveEnrollment({ status: 'COMPLETED', expiresAt }, expiresAt)).toBe(false);
    expect(hasAccessExpired({ expiresAt }, expiresAt)).toBe(true);
    expect(hasAccessExpired({ expiresAt: null }, expiresAt)).toBe(false);
  });

  it('يحفظ التسجيل القديم بلا مدة', () => {
    expect(isActiveEnrollment({ status: 'ACTIVE', expiresAt: null }, new Date())).toBe(true);
  });

  it('التفعيل الجديد لتسجيل قديم مُلغى يدخل السياسة، وذو النافذة لا تُعاد نافذته', () => {
    expect(needsAccessWindow(null)).toBe(true);
    expect(needsAccessWindow({ accessPolicyVersion: null, expiresAt: null })).toBe(true);
    expect(
      needsAccessWindow({ accessPolicyVersion: ACCESS_POLICY_VERSION, expiresAt: new Date() }),
    ).toBe(false);
  });
});
