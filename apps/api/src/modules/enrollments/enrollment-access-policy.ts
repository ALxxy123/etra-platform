import { ConflictException } from '@nestjs/common';

/**
 * سياسة مدة الوصول للمعسكر — **مصدر واحد** لكل مسارات التفعيل.
 *
 * الرقم يُحفظ مع التسجيل (`accessPolicyVersion`) لحظة التفعيل، فتغييرُ السياسة
 * لاحقاً لا يمسّ تواريخ من فُعّل قبله: التاريخ الذي رآه المشترك في رسالة
 * التأكيد هو التاريخ الذي يُطبَّق عليه.
 *
 * التسجيلات القديمة (`accessPolicyVersion = null` و`expiresAt = null`) تبقى على
 * شروطها السابقة. لا يُقلَّص وصولٌ اشتُري بغير هذه السياسة.
 */
export const ACCESS_POLICY_VERSION = 'bootcamp-two-calendar-months-v1';

/** الرياض على UTC+03 ثابتة بلا توقيت صيفي — فالإزاحة الثابتة دقيقة هنا. */
const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;

type ScheduledCourse = {
  deliveryMode?: string | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
};

export type EnrollmentAccessWindow = {
  accessStartsAt: Date;
  expiresAt: Date;
  accessPolicyVersion: string;
};

/**
 * شهران تقويميان بتوقيت الرياض لا ٦٠ يوماً: ١٠ سبتمبر ← ١٠ نوفمبر.
 *
 * يُحفظ الوقت المحلي نفسه، ويُقصّ اليوم إلى آخر يوم صالح في الشهر الهدف
 * (٣١ ديسمبر ← ٢٩ فبراير في السنة الكبيسة) بدل أن يفيض إلى الشهر التالي كما
 * يفعل `setMonth` وحده.
 */
export function addTwoSaudiCalendarMonths(value: Date): Date {
  const local = new Date(value.getTime() + RIYADH_OFFSET_MS);
  const day = local.getUTCDate();
  local.setUTCDate(1);
  local.setUTCMonth(local.getUTCMonth() + 2);
  const lastDay = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0),
  ).getUTCDate();
  local.setUTCDate(Math.min(day, lastDay));
  return new Date(local.getTime() - RIYADH_OFFSET_MS);
}

/**
 * نافذة الوصول لتسجيل يُفعَّل الآن. **لا ترمي أبداً** — تُستدعى داخل تسوية
 * دفعة، وأخذُ المال بلا وصول أسوأ من أي تعارض في الجدول.
 *
 * - المباشر: من بدء المعسكر أو التفعيل، أيهما أحدث — فلا تُستهلك المدة في
 *   انتظار البداية.
 * - المسجّل: من التفعيل.
 */
export function enrollmentAccessWindow(
  course: ScheduledCourse,
  activatedAt = new Date(),
): EnrollmentAccessWindow {
  const startsLater =
    course.deliveryMode !== 'RECORDED' &&
    !!course.startsAt &&
    course.startsAt > activatedAt;
  const accessStartsAt = new Date(
    startsLater ? course.startsAt!.getTime() : activatedAt.getTime(),
  );
  return {
    accessStartsAt,
    expiresAt: addTwoSaudiCalendarMonths(accessStartsAt),
    accessPolicyVersion: ACCESS_POLICY_VERSION,
  };
}

/**
 * هل يمتدّ جدول المعسكر المباشر بعد نهاية وصول من يُفعَّل الآن؟
 *
 * جلسةٌ بعد انتهاء الوصول وعدٌ لا تستطيع المنصة الوفاء به، فالتعارض يُمنع
 * قبل البيع (النشر، والدفع، والمنح) لا بعده.
 */
export function scheduleExceedsAccess(
  course: ScheduledCourse,
  activatedAt = new Date(),
): boolean {
  if (course.deliveryMode === 'RECORDED' || !course.endsAt) return false;
  return course.endsAt > enrollmentAccessWindow(course, activatedAt).expiresAt;
}

export const SCHEDULE_EXCEEDS_ACCESS_MESSAGE =
  'جدول المعسكر يتجاوز مدة الوصول (شهران تقويميان من بدايته) — عدّل موعد النهاية قبل النشر أو البيع';

/** للمسارات التي لم يُؤخذ فيها مال بعد: النشر، وبدء الدفع، والمنح الإداري. */
export function assertScheduleFitsAccess(
  course: ScheduledCourse,
  activatedAt = new Date(),
): void {
  if (scheduleExceedsAccess(course, activatedAt)) {
    throw new ConflictException(SCHEDULE_EXCEEDS_ACCESS_MESSAGE);
  }
}

/**
 * موعدٌ في جدول معسكر (نهاية المعسكر أو نهاية جلسة) لا يتجاوز أقرب انتهاء
 * وصول لمشترك حالي. `null` = لا مشترك بمدة محددة (أو كلهم على السياسة
 * القديمة)، فلا قيد.
 */
export function assertWithinActiveAccess(
  endsAt: Date | null | undefined,
  earliestExpiry: Date | null,
): void {
  if (!endsAt || !earliestExpiry || endsAt <= earliestExpiry) return;
  throw new ConflictException(
    `الموعد يقع بعد انتهاء وصول مشتركين حاليين في المعسكر (أقربه ${formatRiyadh(earliestExpiry)} بتوقيت الرياض) — اختر موعداً قبله`,
  );
}

/**
 * تسجيلٌ قديم مُلغى يُفعَّل من جديد بشراء أو منحة هو تفعيلٌ جديد: يدخل
 * السياسة الحالية بدل أن يرث وصولاً غير محدود اشتُري ثم استُرد.
 * أما التسجيل الذي عليه نافذة محفوظة فلا تُعاد نافذته — لا تمديد ضمني.
 */
export function needsAccessWindow(
  existing: { accessPolicyVersion?: string | null; expiresAt?: Date | null } | null,
): boolean {
  return !existing || (!existing.accessPolicyVersion && !existing.expiresAt);
}

export function hasAccessExpired(
  enrollment: { expiresAt?: Date | null } | null,
  now = new Date(),
): boolean {
  return !!enrollment?.expiresAt && enrollment.expiresAt <= now;
}

function formatRiyadh(value: Date): string {
  return new Intl.DateTimeFormat('ar-SA', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Asia/Riyadh',
    calendar: 'gregory',
  }).format(value);
}
