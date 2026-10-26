/**
 * أدوات عرض مشتركة بين صفحة مستحقات المرشدين وصفحة تفاصيل المرشد.
 *
 * الأشهر بتوقيت الرياض كما يحسبها الخادم، والتقويم ميلادي صراحةً: `ar-SA`
 * الافتراضي هجري فيلتبس «أكتوبر» على المحاسب بشهر آخر.
 */

const REPORT_TZ = "Asia/Riyadh";
const AR_GREGORY = "ar-SA-u-ca-gregory";

/** مفتاح `YYYY-MM` للحظة بتوقيت الرياض — مطابق لما يحسبه الخادم. */
export function riyadhMonthKey(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    timeZone: REPORT_TZ,
  }).formatToParts(value);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  return `${year}-${month}`;
}

/** من أول شهر إلى الشهر الجاري، الأحدث أولاً. */
export function monthOptions(first: string | null, current: string): string[] {
  const start = first && first <= current ? first : current;
  const [startYear, startMonth] = start.split("-").map(Number) as [
    number,
    number,
  ];
  const [endYear, endMonth] = current.split("-").map(Number) as [
    number,
    number,
  ];
  const months: string[] = [];
  let year = startYear;
  let month = startMonth;
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months.reverse();
}

export function isMonthKey(value: string | null): value is string {
  return value !== null && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function monthLabel(key: string): string {
  const [year, month] = key.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat(AR_GREGORY, {
    year: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 15)));
}

/** التاريخ واليوم بتوقيت الرياض: «الاثنين، ٥ أكتوبر ٢٠٢٦». */
export function riyadhDate(iso: string): string {
  return new Intl.DateTimeFormat(AR_GREGORY, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: REPORT_TZ,
  }).format(new Date(iso));
}

/** تاريخ مختصر بتوقيت الرياض: «٢٠ أكتوبر ٢٠٢٦». */
export function riyadhShortDate(iso: string): string {
  return new Intl.DateTimeFormat(AR_GREGORY, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: REPORT_TZ,
  }).format(new Date(iso));
}

/** الساعة بتوقيت الرياض: «١٢:١٥ م». */
export function riyadhTime(iso: string): string {
  return new Intl.DateTimeFormat(AR_GREGORY, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: REPORT_TZ,
  }).format(new Date(iso));
}

/** للتصدير: `2026-10-05 12:15` بتوقيت الرياض، يُفرز نصّاً في Excel. */
export function riyadhStamp(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: REPORT_TZ,
  }).formatToParts(new Date(iso));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

export const PROVIDER_LABELS: Record<string, string> = {
  MOYASAR: "مويسر",
  STREAMPAY: "بطاقة / Apple Pay",
  TABBY: "تابي (تقسيط)",
  MOCK: "تجريبية",
  OFFLINE: "تحويل بنكي",
};

/**
 * جذر القسم المالي حسب الدور: الأدمن تحت `/admin/finance/mentors` والمحاسب
 * تحت `/finance/mentors`. الصفحة واحدة، والرابط يبقى داخل قسم صاحبه.
 */
export function payoutsBase(pathname: string): string {
  return pathname.startsWith("/finance") ? "/finance/mentors" : "/admin/finance/mentors";
}
