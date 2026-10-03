import { describe, expect, it } from 'vitest';
import { WORKDAY_MINUTES, addBusinessMinutes, businessMinutesBetween } from './business-hours';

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
