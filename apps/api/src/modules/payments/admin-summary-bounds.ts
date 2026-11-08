/**
 * بدايات «اليوم» و«الشهر» و«السنة» بتوقيت الرياض، كلحظات UTC.
 *
 * كان ملخّص اللوحة يبنيها بـ`new Date(y, m, d)` — أي بمنطقة **خادم الـAPI**
 * (UTC على CranL). فكان «إيراد اليوم» يبدأ الساعة ٣ فجراً بتوقيت الرياض بينما
 * منحنى الإيراد تحته (`reports.revenueSeries`) يقطع الأيام بتوقيت الرياض:
 * بيعة الساعة ١ فجراً تظهر في عمود اليوم على المنحنى ولا تظهر في «إيراد اليوم».
 * والشهر والسنة كذلك في أول ثلاث ساعات منهما.
 *
 * الرياض UTC+3 ثابتة بلا توقيت صيفي، فالإزاحة الثابتة صحيحة.
 */
const RIYADH_OFFSET_MS = 3 * 3_600_000;

export function riyadhPeriodStarts(now: Date): {
  startOfToday: Date;
  startOfMonth: Date;
  startOfYear: Date;
} {
  // «ساعة حائط» الرياض ممثّلة في حقول UTC لكائن مُزاح.
  const local = new Date(now.getTime() + RIYADH_OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const d = local.getUTCDate();
  return {
    startOfToday: new Date(Date.UTC(y, m, d) - RIYADH_OFFSET_MS),
    startOfMonth: new Date(Date.UTC(y, m, 1) - RIYADH_OFFSET_MS),
    startOfYear: new Date(Date.UTC(y, 0, 1) - RIYADH_OFFSET_MS),
  };
}
