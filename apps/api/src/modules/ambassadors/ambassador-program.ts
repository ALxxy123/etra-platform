/**
 * قواعد برنامج السفراء — دوال نقيّة تُختبر بلا قاعدة.
 *
 * ## القاعدة كما أقرّتها الإدارة
 *
 * - العمولة **شهرية بالشرائح**: عدد عمليات الشراء المؤهَّلة في الشهر يحدّد
 *   مبلغاً واحداً للشهر كله (٥–٩ ⇐ ٧٥، ١٠–١٩ ⇐ ١٥٠، ٢٠–٢٩ ⇐ ٣٠٠، ٣٠+ ⇐ ٤٥٠).
 * - المؤهَّل: مدفوع ومحصَّل فعلاً (مبلغ بعد الخصم > ٠)، لمنتج مؤهَّل، وغير
 *   مستردّ ولا ملغى.
 * - الاستحقاق بعد انقضاء مهلة الاسترداد لآخر عملية في الشهر — أي بعد نهاية
 *   الشهر بمهلة الاسترداد. قبلها يبقى الشهر «قيد الاحتساب».
 *
 * الشهر بتوقيت الرياض (UTC+3 بلا توقيت صيفي)، فعملية الساعة ١١ ليلاً في آخر
 * يوم تُحسب لشهرها لا للشهر التالي.
 */

export { normalizeSaudiIban } from '@etra/validators';

export type AmbassadorTier = { minSales: number; amount: number };

/** إزاحة الرياض عن UTC بالمللي ثانية — ثابتة طوال السنة. */
const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** `YYYY-MM` للحظة بتوقيت الرياض. */
export function riyadhPeriod(at: Date): string {
  const local = new Date(at.getTime() + RIYADH_OFFSET_MS);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** بداية الشهر ونهايته (حصرية) كلحظتين UTC. */
export function periodBounds(period: string): { start: Date; end: Date } {
  const [year, month] = period.split('-').map(Number) as [number, number];
  const start = new Date(Date.UTC(year, month - 1, 1) - RIYADH_OFFSET_MS);
  const end = new Date(Date.UTC(year, month, 1) - RIYADH_OFFSET_MS);
  return { start, end };
}

export function riyadhDayWindow(days: number, now: Date) {
  const local = new Date(now.getTime() + RIYADH_OFFSET_MS);
  local.setUTCHours(0, 0, 0, 0);
  const start = local.getTime() - RIYADH_OFFSET_MS - (days - 1) * DAY_MS;
  return {
    start: new Date(start),
    through: now,
    previousStart: new Date(start - days * DAY_MS),
    previousThrough: new Date(now.getTime() - days * DAY_MS),
    dayKeys: Array.from({ length: days }, (_, i) =>
      new Date(start + RIYADH_OFFSET_MS + i * DAY_MS).toISOString().slice(0, 10),
    ),
  };
}

/** لحظة استحقاق عمولة الشهر: نهايته + مهلة الاسترداد. */
export function periodSettlesAt(
  period: string,
  refundWindowDays: number,
): Date {
  return new Date(
    periodBounds(period).end.getTime() + refundWindowDays * DAY_MS,
  );
}

export function isPeriodSettled(
  period: string,
  refundWindowDays: number,
  now: Date,
): boolean {
  return now.getTime() >= periodSettlesAt(period, refundWindowDays).getTime();
}

/** الشرائح مرتّبة تصاعدياً بعد إسقاط المعطّل منها (مبلغ صفر). */
export function normalizeTiers(tiers: AmbassadorTier[]): AmbassadorTier[] {
  return tiers
    .filter((tier) => tier.minSales > 0 && tier.amount > 0)
    .sort((a, b) => a.minSales - b.minSales);
}

/** الشريحة التي بلغها العدد — `null` تحت أول شريحة. */
export function tierFor(
  sales: number,
  tiers: AmbassadorTier[],
): AmbassadorTier | null {
  let reached: AmbassadorTier | null = null;
  for (const tier of normalizeTiers(tiers)) {
    if (sales >= tier.minSales) reached = tier;
  }
  return reached;
}

export function tierAmount(sales: number, tiers: AmbassadorTier[]): number {
  return tierFor(sales, tiers)?.amount ?? 0;
}

/** الشريحة التالية وما بقي لبلوغها — `null` بعد آخر شريحة. */
export function nextTier(
  sales: number,
  tiers: AmbassadorTier[],
): { tier: AmbassadorTier; remaining: number } | null {
  const next = normalizeTiers(tiers).find((tier) => sales < tier.minSales);
  return next ? { tier: next, remaining: next.minSales - sales } : null;
}

/**
 * الرصيد القابل للصرف: العمولات المستحقة ناقص كل طلب صرف لم يُرفض. الطلب
 * المعلّق يحجز مبلغه، والمرفوض يعيده تلقائياً.
 */
export function availableBalance(
  earned: number,
  payouts: Array<{ amount: number; status: string }>,
): number {
  const reserved = payouts
    .filter((payout) => payout.status !== 'FAILED')
    .reduce((sum, payout) => sum + payout.amount, 0);
  return Math.max(0, Math.round((earned - reserved) * 100) / 100);
}

/** رمز السفير كما يُكتب في الرابط: حروف وأرقام لاتينية فقط. */
export function normalizeAmbassadorCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return /^[A-Z0-9]{4,32}$/.test(code) ? code : null;
}
