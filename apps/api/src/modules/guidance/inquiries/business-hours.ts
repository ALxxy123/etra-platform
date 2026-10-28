import { GUIDANCE_SLA_WORKDAY, DEFAULT_GUIDANCE_BUSINESS_CALENDAR, type GuidanceBusinessCalendar } from '@etra/validators';

/**
 * ساعات العمل يحددها الأدمن بتوقيت الرياض، وتثبت على السؤال عند إنشائه، باستثناء
 * الإجازات المسجّلة. «٤٨ ساعة عمل» ستة أيام عمل — لا يومان. دوال نقيّة بالدقائق.
 *
 * الرياض بلا توقيت صيفي: UTC+3 دائماً، فالحساب بإزاحة ثابتة لا بمكتبة مناطق.
 */
const MINUTE = 60_000;
const RIYADH_OFFSET_MINUTES = 3 * 60;
const DAY_MINUTES = 24 * 60;
const { startHour, endHour } = GUIDANCE_SLA_WORKDAY;
const OPEN = startHour * 60;
const CLOSE = endHour * 60;
export const WORKDAY_MINUTES = CLOSE - OPEN;

/** اللحظة بدقائق «الرياض المحلية» منذ بداية العصر، مقطوعة إلى الدقيقة. */
const toLocalMinutes = (date: Date) => Math.floor(date.getTime() / MINUTE) + RIYADH_OFFSET_MINUTES;
const fromLocalMinutes = (minutes: number) => new Date((minutes - RIYADH_OFFSET_MINUTES) * MINUTE);

function isWorkday(dayIndex: number, holidays: ReadonlySet<string>, calendar: GuidanceBusinessCalendar): boolean {
  // 1970-01-01 خميس ⇒ يوم الأسبوع = (الفهرس + 4) % 7، والأحد = 0.
  const weekday = (((dayIndex + 4) % 7) + 7) % 7;
  if (!calendar.days.includes(weekday)) return false;
  return !holidays.has(new Date(dayIndex * DAY_MINUTES * MINUTE).toISOString().slice(0, 10));
}

/** دقائق العمل بين لحظتين (صفر إن سبقت الثانية الأولى). */
export function businessMinutesBetween(from: Date, to: Date, holidays: ReadonlySet<string> = new Set(), calendar: GuidanceBusinessCalendar = DEFAULT_GUIDANCE_BUSINESS_CALENDAR): number {
  const start = toLocalMinutes(from);
  const end = toLocalMinutes(to);
  if (end <= start) return 0;
  let total = 0;
  for (let day = Math.floor(start / DAY_MINUTES); day <= Math.floor(end / DAY_MINUTES); day++) {
    if (!isWorkday(day, holidays, calendar)) continue;
    const open = day * DAY_MINUTES + calendar.startHour * 60;
    const close = day * DAY_MINUTES + calendar.endHour * 60;
    const overlap = Math.min(end, close) - Math.max(start, open);
    if (overlap > 0) total += overlap;
  }
  return total;
}

/** اللحظة التي تكتمل عندها `minutes` دقيقة عمل بعد `from`. */
export function addBusinessMinutes(from: Date, minutes: number, holidays: ReadonlySet<string> = new Set(), calendar: GuidanceBusinessCalendar = DEFAULT_GUIDANCE_BUSINESS_CALENDAR): Date {
  let remaining = Math.max(0, Math.round(minutes));
  let cursor = toLocalMinutes(from);
  // Even a sparse approved calendar (one hour each week) must support the
  // package SLA. Each excluded date can remove at most one weekly workday.
  const maxDays = (Math.ceil(remaining / ((calendar.endHour - calendar.startHour) * 60)) + holidays.size + 2) * 7;
  for (let guard = 0; guard < maxDays; guard++) {
    const day = Math.floor(cursor / DAY_MINUTES);
    const open = day * DAY_MINUTES + calendar.startHour * 60;
    const close = day * DAY_MINUTES + calendar.endHour * 60;
    if (isWorkday(day, holidays, calendar) && cursor < close) {
      const start = Math.max(cursor, open);
      const available = close - start;
      if (remaining <= available) return fromLocalMinutes(start + remaining);
      remaining -= available;
    }
    cursor = (day + 1) * DAY_MINUTES;
  }
  throw new Error('تعذّر حساب موعد مستوى الخدمة: لا أيام عمل في المدى');
}
