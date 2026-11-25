/**
 * أهلية وسيلة الدفع بالمبلغ — القاعدة الوحيدة، دالة خالصة.
 *
 * ### لماذا هنا لا في الخادم وحده
 *
 * الخادم هو الحَكَم: يفرض القاعدة عند إنشاء الجلسة ولا يثق بما ترسله الواجهة.
 * لكن إعلان التقسيط في صفحة المعسكر يحتاج الجواب نفسه للزائر بلا طلب لكل
 * سعر. فالمقارنة **تُكتب مرّة واحدة هنا** ويستوردها الطرفان، والحدّ نفسه
 * (`minAmountMinor`) يأتي من إعداد الخادم لا من ثابت في الواجهة.
 *
 * ### لماذا الهللة عدداً صحيحاً
 *
 * `100.99 < 101` صحيحة في الفاصلة العائمة، لكن `0.1 + 0.2 !== 0.3`، ومبلغٌ
 * محسوب بعد خصم نسبةٍ قد يقع على حدّ الفاصلة. فالمبلغ يُحوَّل إلى هللات
 * صحيحة **من تمثيله العشري بمنزلتين** ثم يُقارَن عدداً بعدد.
 */

/**
 * رموز أخطاء الدفع الثابتة — يقرؤها الخادم والواجهة من هنا وحدها.
 *
 * الواجهة تقرّر بالرمز لا برقم حالة HTTP: ٤٠٠ وحده لا يميّز «جوال ناقص» من
 * «كوبون مرفوض» من «فشل تحقق»، وتفسيره بأحدها كان يعرض خطأً لا يخصّ المشتري.
 */
export const PAYMENT_ERROR_CODES = {
  /** المبلغ النهائي خارج حدود الوسيلة (تابي دون الحدّ الأدنى). */
  METHOD_AMOUNT_INELIGIBLE: 'PAYMENT_METHOD_AMOUNT_INELIGIBLE',
  /** تابي يحتاج جوالاً سعودياً صالحاً لهذا المشتري. */
  TABBY_PHONE_REQUIRED: 'TABBY_PHONE_REQUIRED',
  /** تابي غير مهيّأ أو غير متاح لهذا الحساب. */
  TABBY_UNAVAILABLE: 'TABBY_UNAVAILABLE',
} as const;
export type PaymentErrorCode = (typeof PAYMENT_ERROR_CODES)[keyof typeof PAYMENT_ERROR_CODES];

/** أكبر مبلغ نقبله بالهللة (~١٠٠ مليار ريال) — يبقى عدداً صحيحاً آمناً في JS. */
const MAX_MINOR = 10_000_000_000_000;

/** حدّا وسيلة دفع بالهللة. `null` = بلا حدّ من هذه الجهة. */
export interface PaymentAmountRule {
  minAmountMinor: number | null;
  maxAmountMinor: number | null;
}

export type PaymentAmountIneligibility = 'INVALID_AMOUNT' | 'BELOW_MINIMUM' | 'ABOVE_MAXIMUM';

export type PaymentAmountEligibility =
  | { eligible: true }
  | { eligible: false; reason: PaymentAmountIneligibility };

/** قاعدة بلا حدود — للوسائل التي لا قيد مبلغ عليها (البطاقة). */
export const UNBOUNDED_AMOUNT_RULE: PaymentAmountRule = Object.freeze({
  minAmountMinor: null,
  maxAmountMinor: null,
});

/**
 * ريالات ⇒ هللات صحيحة، أو `null` لمبلغ غير صالح (سالب، غير منتهٍ، كبير).
 *
 * `toFixed(2)` يقرّب التمثيل العشري لا القيمة الثنائية: `100.99` ⇒ «100.99»
 * ⇒ 10099 بالضبط، بينما `100.99 * 100` يعطي 10098.999999999998.
 */
export function sarToMinor(amount: number): number | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return null;
  const fixed = amount.toFixed(2);
  if (!/^\d+\.\d{2}$/.test(fixed)) return null;
  const minor = Number(fixed.replace('.', ''));
  return Number.isSafeInteger(minor) && minor <= MAX_MINOR ? minor : null;
}

function isMinor(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_MINOR;
}

/**
 * هل يصلح هذا المبلغ لهذه القاعدة؟ الحدّ الأدنى **شامل**: ١٠١ ريال مؤهَّل
 * بحدّ ١٠١، و١٠٠٫٩٩ ليس كذلك. وأي مدخل غير صالح يُرفض (fail closed).
 */
export function evaluatePaymentAmount(
  amountMinor: number,
  rule: PaymentAmountRule,
): PaymentAmountEligibility {
  if (!isMinor(amountMinor)) return { eligible: false, reason: 'INVALID_AMOUNT' };
  const { minAmountMinor, maxAmountMinor } = rule;
  // قاعدةٌ تالفة لا تفتح الوسيلة: حدٌّ غير مفهوم يُعامَل رفضاً لا غياباً.
  if (minAmountMinor !== null && !isMinor(minAmountMinor)) {
    return { eligible: false, reason: 'INVALID_AMOUNT' };
  }
  if (maxAmountMinor !== null && !isMinor(maxAmountMinor)) {
    return { eligible: false, reason: 'INVALID_AMOUNT' };
  }
  if (minAmountMinor !== null && amountMinor < minAmountMinor) {
    return { eligible: false, reason: 'BELOW_MINIMUM' };
  }
  if (maxAmountMinor !== null && amountMinor > maxAmountMinor) {
    return { eligible: false, reason: 'ABOVE_MAXIMUM' };
  }
  return { eligible: true };
}

/** هللات ⇒ نصّ ريال للعرض: 10100 ⇒ «101»، 10150 ⇒ «101.50». */
export function formatMinorAsSar(minor: number): string {
  if (!isMinor(minor)) return '0';
  const whole = Math.floor(minor / 100);
  const fraction = minor % 100;
  return fraction === 0 ? String(whole) : `${whole}.${String(fraction).padStart(2, '0')}`;
}
