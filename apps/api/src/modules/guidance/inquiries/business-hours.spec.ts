import { describe, expect, it } from 'vitest';
import { WORKDAY_MINUTES, addBusinessMinutes, businessMinutesBetween } from './business-hours';
import { guidanceBusinessCalendarSchema } from '@etra/validators';

/** لحظة بتوقيت الرياض (UTC+3). 2026-10-04 أحد، و2026-10-08 خميس، و2026-10-09 جمعة. */
const riyadh = (date: string, time: string) => new Date(`${date}T${time}:00+03:00`);

describe('businessMinutesBetween — §32', () => {
  it('يوم العمل ثماني ساعات: ٩ إلى ٥ بتوقيت الرياض', () => {
    expect(WORKDAY_MINUTES).toBe(480);
    expect(businessMinutesBetween(riyadh('2026-10-04', '09:00'), riyadh('2026-10-04', '17:00'))).toBe(480);
    expect(businessMinutesBetween(riyadh('2026-10-04', '07:00'), riyadh('2026-10-04', '23:00'))).toBe(480);
    expect(businessMinutesBetween(riyadh('2026-10-04', '10:30'), riyadh('2026-10-04', '12:00'))).toBe(90);
  });

  it('الجمعة والسبت خارج الحساب، وكذلك ما بعد الدوام', () => {
    // الخميس ١٦:٠٠ إلى الأحد ١٠:٠٠ = ساعة الخميس + ساعة الأحد.
    expect(businessMinutesBetween(riyadh('2026-10-08', '16:00'), riyadh('2026-10-11', '10:00'))).toBe(120);
    expect(businessMinutesBetween(riyadh('2026-10-09', '09:00'), riyadh('2026-10-10', '17:00'))).toBe(0);
    expect(businessMinutesBetween(riyadh('2026-10-04', '18:00'), riyadh('2026-10-05', '08:00'))).toBe(0);
  });

  it('الإجازة المسجّلة تُستثنى، والترتيب المعكوس صفر', () => {
    const holidays = new Set(['2026-10-05']);
    expect(businessMinutesBetween(riyadh('2026-10-04', '09:00'), riyadh('2026-10-06', '17:00'), holidays)).toBe(960);
    expect(businessMinutesBetween(riyadh('2026-10-06', '09:00'), riyadh('2026-10-04', '09:00'))).toBe(0);
  });
});

describe('addBusinessMinutes', () => {
  it('يحسب تقويم الإدارة بأيام وساعات مختلفة دون افتراض أسبوع ثابت', () => {
    const calendar = guidanceBusinessCalendarSchema.parse({ days: [5, 6], startHour: 18, endHour: 22 });
    const start = riyadh('2026-10-08', '20:00');
    const due = addBusinessMinutes(start, 300, new Set(), calendar);
    expect(due).toEqual(riyadh('2026-10-10', '19:00'));
    expect(businessMinutesBetween(start, due, new Set(), calendar)).toBe(300);
    expect(guidanceBusinessCalendarSchema.safeParse({ ...calendar, days: [] }).success).toBe(false);
    expect(guidanceBusinessCalendarSchema.safeParse({ ...calendar, days: [5, 5] }).success).toBe(false);
    expect(guidanceBusinessCalendarSchema.safeParse({ ...calendar, endHour: 18 }).success).toBe(false);
    const sparse = guidanceBusinessCalendarSchema.parse({ days: [0], startHour: 9, endHour: 10 });
    const sparseStart = riyadh('2026-10-04', '09:00');
    const sparseEnd = addBusinessMinutes(sparseStart, 120 * 60, new Set(), sparse);
    expect(businessMinutesBetween(sparseStart, sparseEnd, new Set(), sparse)).toBe(120 * 60);
  });
  it('«٤٨ ساعة عمل» ستة أيام عمل لا يومان', () => {
    // الأحد ٠٩:٠٠ + ٤٨ ساعة عمل = نهاية الأحد التالي (٦ أيام عمل عبر عطلة أسبوع).
    expect(addBusinessMinutes(riyadh('2026-10-04', '09:00'), 48 * 60)).toEqual(riyadh('2026-10-11', '17:00'));
    expect(addBusinessMinutes(riyadh('2026-10-04', '09:00'), 8 * 60)).toEqual(riyadh('2026-10-04', '17:00'));
    expect(addBusinessMinutes(riyadh('2026-10-04', '13:00'), 8 * 60)).toEqual(riyadh('2026-10-05', '13:00'));
  });

  it('سؤال خارج الدوام يبدأ عدّه من أول ساعة عمل', () => {
    expect(addBusinessMinutes(riyadh('2026-10-08', '20:00'), 60)).toEqual(riyadh('2026-10-11', '10:00'));
    expect(addBusinessMinutes(riyadh('2026-10-09', '12:00'), 30)).toEqual(riyadh('2026-10-11', '09:30'));
    expect(addBusinessMinutes(riyadh('2026-10-04', '06:00'), 0)).toEqual(riyadh('2026-10-04', '09:00'));
  });

  it('يتخطّى الإجازة، ويطابق عكسه', () => {
    const holidays = new Set(['2026-10-05']);
    const due = addBusinessMinutes(riyadh('2026-10-04', '16:00'), 120, holidays);
    expect(due).toEqual(riyadh('2026-10-06', '10:00'));
    expect(businessMinutesBetween(riyadh('2026-10-04', '16:00'), due, holidays)).toBe(120);
  });
});
