import type { LifecycleCategory } from '@prisma/client';

/**
 * سجلّ رسائل رحلة المتعلّم — **مصدر واحد** للنوع وفئته ووصفه في لوحة الإدارة.
 *
 * الفئة تحكم أمرين: هل تُلغيها تفضيلات المستخدم، وهل تخضع لسقف الإرسال.
 * - `SERVICE`: خدمة لازمة (تأكيد، انتهاء وصول، استرداد…) — تصل دائماً.
 * - `REMINDER`: موعد مهمة أو جلسة — يُلغى من التفضيلات، ولا سقف عليه لأن
 *   إسقاط تذكير جلسة الغد لأجل رسالة تحفيز أمس خسارةٌ لا تنظيم.
 * - `MOTIVATION`: متابعة وتحفيز — يُلغى من التفضيلات ويخضع للسقف.
 */
export const LIFECYCLE_KINDS = {
  welcome: { category: 'SERVICE', label: 'تأكيد التسجيل وتاريخ نهاية الوصول' },
  seat_gift: { category: 'SERVICE', label: 'تفعيل هدية معسكر للمستفيد' },
  no_start: { category: 'MOTIVATION', label: 'لم يبدأ التعلّم بعد يومين من الإتاحة' },
  inactive_5: { category: 'MOTIVATION', label: 'توقّف التعلّم ٥ أيام' },
  inactive_10: { category: 'MOTIVATION', label: 'عرض المساعدة بعد ١٠ أيام' },
  weekly_digest: { category: 'MOTIVATION', label: 'الملخص الأسبوعي للطالب' },
  assignment_due: { category: 'REMINDER', label: 'مهمة يقترب موعد تسليمها' },
  assignment_overdue: { category: 'REMINDER', label: 'مهمة مطلوبة فات موعدها' },
  session_reminder: { category: 'REMINDER', label: 'جلسة قادمة خلال ٢٤ ساعة' },
  session_replay: { category: 'REMINDER', label: 'تسجيل جلسة لم يُسجَّل حضورها' },
  assignment_returned: { category: 'SERVICE', label: 'مهمة أعادها المرشد للتعديل' },
  session_updated: { category: 'SERVICE', label: 'تغيير موعد جلسة أو إلغاؤها' },
  expiry_14: { category: 'SERVICE', label: 'بقي أسبوعان على نهاية الوصول' },
  expiry_7: { category: 'SERVICE', label: 'بقي أسبوع على نهاية الوصول' },
  expiry_1: { category: 'SERVICE', label: 'بقي يوم على نهاية الوصول' },
  expired: { category: 'SERVICE', label: 'انتهاء الوصول' },
  support_update: { category: 'SERVICE', label: 'ردّ الدعم على تذكرة' },
  payment_refunded: { category: 'SERVICE', label: 'إتمام استرداد دفعة' },
  mentor_digest: { category: 'SERVICE', label: 'الملخص الأسبوعي للمرشد' },
  admin_alert: { category: 'SERVICE', label: 'تنبيه تشغيلي يومي للإدارة' },
  // «إرشاد إترا» (منتج مستقل عن المعسكرات): نسخة بريدية من إشعار الطالب داخل المنصة.
  guidance_update: { category: 'SERVICE', label: 'تحديث في رحلة إرشاد إترا' },
  guidance_nudge: { category: 'MOTIVATION', label: 'خطوة متابعة مساعدة في إرشاد إترا' },
} as const satisfies Record<string, { category: LifecycleCategory; label: string }>;

export type LifecycleKind = keyof typeof LIFECYCLE_KINDS;

export function isLifecycleKind(kind: string): kind is LifecycleKind {
  return Object.prototype.hasOwnProperty.call(LIFECYCLE_KINDS, kind);
}

export function categoryOf(kind: LifecycleKind): LifecycleCategory {
  return LIFECYCLE_KINDS[kind].category;
}

/**
 * فئات يملك المستخدم إيقافها. `news` ليست من رسائل الرحلة — هي بثّ الإعلانات
 * بالبريد (`AnnouncementsService`) — لكنها تُدار من صفحة التفضيلات نفسها.
 */
export const PREFERENCE_KEYS = ['reminders', 'motivation', 'news'] as const;
export type PreferenceKey = (typeof PREFERENCE_KEYS)[number];

export function preferenceKeyFor(category: LifecycleCategory): PreferenceKey | null {
  if (category === 'REMINDER') return 'reminders';
  if (category === 'MOTIVATION') return 'motivation';
  return null;
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** رسائل التحفيز: رسالة في اليوم، وثلاث في الأسبوع عبر كل معسكرات المستخدم. */
export const MOTIVATION_DAILY_CAP = 1;
export const MOTIVATION_WEEKLY_CAP = 3;

/** رسالة بقيت في الصندوق أطول من هذا (عطل مزوّد طويل) فات أوانها ولا تُرسل. */
export const STALE_AFTER_MS = 2 * DAY;

export const MAX_ATTEMPTS = 5;

/** إعادة المحاولة بتباعد أُسّي: دقيقة، دقيقتان، أربع… بسقف يوم. */
export function retryDelay(attempt: number): number {
  return Math.min(DAY, MINUTE * 2 ** Math.max(0, attempt - 1));
}

/*
 * ⚠️ **نطاقات متصلة لا نوافذ ضيقة** — على نمط `session-reminders.service.ts`.
 *
 * كل مرحلة تمتد حتى تبدأ التي بعدها، فأول دورة تعمل بعد عطل تلتقط المرحلة
 * **الحالية** وحدها: الطالب الذي فاته تذكير «أسبوعين» أثناء العطل يصله تذكير
 * «أسبوع» في موعده، لا الاثنان معاً. ومفتاح منع التكرار يمنع إعادة المرحلة.
 */

export type ExpiryKind = 'expiry_14' | 'expiry_7' | 'expiry_1' | 'expired';

/** مرحلة تذكير انتهاء الوصول الحالية. رسالة الانتهاء صالحة ٣ أيام بعده ثم تسقط. */
export function expiryStage(now: Date, expiresAt: Date): ExpiryKind | null {
  const left = expiresAt.getTime() - now.getTime();
  if (left <= 0) return left > -3 * DAY ? 'expired' : null;
  if (left <= DAY) return 'expiry_1';
  if (left <= 7 * DAY) return 'expiry_7';
  if (left <= 14 * DAY) return 'expiry_14';
  return null;
}

export type InactivityKind = 'no_start' | 'inactive_5' | 'inactive_10';

/**
 * مرحلة المتابعة لطالب لم يتعلّم منذ مدة.
 *
 * يُقاس من آخر نشاط تعلّم فعلي (لا آخر دخول)، أو من إتاحة المحتوى لمن لم
 * يبدأ. بعد عرض المساعدة (١٠ أيام) تتوقف السلسلة: لا إلحاح حتى يعود الطالب
 * فتبدأ سلسلة جديدة من نشاطه الجديد.
 */
export function inactivityStage(
  now: Date,
  availableAt: Date,
  lastActivity: Date | null,
): InactivityKind | null {
  const elapsed = now.getTime() - (lastActivity ?? availableAt).getTime();
  if (elapsed >= 10 * DAY) return elapsed < 14 * DAY ? 'inactive_10' : null;
  if (elapsed >= 5 * DAY) return lastActivity ? 'inactive_5' : null;
  if (elapsed >= 2 * DAY) return lastActivity ? null : 'no_start';
  return null;
}

/**
 * تذكير المهمة: قبل الموعد بيومين حتى حلوله، ثم «ما زالت بانتظارك» بعد يوم
 * من فواته — للمطلوبة وحدها، فالاختيارية لا توصف بالمتأخرة.
 */
export function assignmentStage(
  now: Date,
  dueAt: Date,
  isRequired: boolean,
): 'assignment_due' | 'assignment_overdue' | null {
  const untilDue = dueAt.getTime() - now.getTime();
  if (untilDue > 0 && untilDue <= 2 * DAY) return 'assignment_due';
  if (isRequired && untilDue <= -DAY && untilDue > -3 * DAY) return 'assignment_overdue';
  return null;
}

/**
 * بريد تذكير الجلسة: خلال ٢٤ ساعة قبلها وحتى ساعة من بدئها. الساعة الأخيرة
 * يغطيها إشعار المنصة (قبل ربع ساعة) — بريدٌ قبل الجلسة بدقائق يُقرأ بعدها.
 */
export function sessionReminderDue(now: Date, startAt: Date): boolean {
  const untilStart = startAt.getTime() - now.getTime();
  return untilStart > HOUR && untilStart <= DAY;
}

/** الرياض UTC+03 ثابتة — فاليوم والأسبوع المحليان بإزاحة ثابتة دقيقان. */
const RIYADH_OFFSET_MS = 3 * HOUR;

function riyadhLocal(now: Date): Date {
  return new Date(now.getTime() + RIYADH_OFFSET_MS);
}

/** مفتاح اليوم بتوقيت الرياض `YYYY-MM-DD` — لمنع تكرار الرسائل اليومية. */
export function riyadhDayKey(now: Date): string {
  return riyadhLocal(now).toISOString().slice(0, 10);
}

/** مفتاح الأسبوع بتوقيت الرياض، يبدأ الأحد — `YYYY-MM-DD` لأحد ذلك الأسبوع. */
export function riyadhWeekKey(now: Date): string {
  const local = riyadhLocal(now);
  const sunday = new Date(local.getTime() - local.getUTCDay() * DAY);
  return sunday.toISOString().slice(0, 10);
}

/** الملخصات الأسبوعية صباح الأحد بتوقيت الرياض (بعد التاسعة). */
export function isWeeklyDigestTime(now: Date): boolean {
  const local = riyadhLocal(now);
  return local.getUTCDay() === 0 && local.getUTCHours() >= 9;
}

/** تنبيه الإدارة اليومي بعد التاسعة صباحاً بتوقيت الرياض. */
export function isDailyAlertTime(now: Date): boolean {
  return riyadhLocal(now).getUTCHours() >= 9;
}
