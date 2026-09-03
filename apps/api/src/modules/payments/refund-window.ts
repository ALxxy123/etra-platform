import { REFUND_WINDOW_DAYS } from '@etra/constants';

/**
 * مهلة الاسترداد — دالة نقيّة تُحسب من الوقت، على نمط `bootcamp-status.ts`.
 *
 * نقيّة بلا Prisma ولا Nest ليُختبر كل فرع منها بلا قاعدة بيانات، ولأن حدّ
 * المهلة قرار سياسة لا استعلام: خلطه بالاستعلام يجعل الحالة الحديّة (اليوم
 * الثالث بالضبط) غير قابلة للاختبار إلا بتلاعب بتواريخ القاعدة.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export { REFUND_WINDOW_DAYS };

/**
 * كم يوماً مضى على السداد؟ `null` لدفعة بلا `paidAt` — لا نُرجع صفراً، فالصفر
 * يعني «اليوم» وهو ادّعاء بتاريخ لا نعرفه.
 */
export function daysSincePayment(
  paidAt: Date | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!paidAt) return null;
  return Math.floor((now.getTime() - paidAt.getTime()) / DAY_MS);
}

/**
 * هل الدفعة داخل مهلة الاسترداد؟
 *
 * دفعة بلا `paidAt` تُعدّ **خارج** المهلة: لا تُثبت أنها داخلها، والافتراض
 * لصالح الاسترداد يفتح باباً بلا حدّ زمني على دفعات ناقصة السجل. والأدمن يبقى
 * قادراً على تجاوزها صراحةً بملاحظة مسجَّلة.
 */
export function isWithinRefundWindow(
  paidAt: Date | null | undefined,
  now: Date = new Date(),
): boolean {
  const days = daysSincePayment(paidAt, now);
  if (days === null) return false;
  // سالب = تاريخ سداد في المستقبل (ساعة خادم منحرفة). داخل المهلة لا خارجها:
  // رفضُ دفعةٍ سُدّدت للتوّ بحجّة انقضاء مهلتها عبثٌ ظاهر.
  return days < REFUND_WINDOW_DAYS;
}
