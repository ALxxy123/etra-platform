/**
 * نصوص تابي المعتمدة — حرفياً كما في توثيقهم (Checkout Flow)، لأن قائمة
 * الاعتماد تفحص النص نفسه. لا تُعاد صياغتها.
 */

export type TabbyRejectionReason =
  | 'not_available'
  | 'order_amount_too_high'
  | 'order_amount_too_low';

export const TABBY_REJECTION_MESSAGES: Record<TabbyRejectionReason, string> = {
  not_available:
    'نأسف، تابي غير قادرة على الموافقة على هذه العملية. الرجاء استخدام طريقة دفع أخرى.',
  order_amount_too_high:
    'قيمة الطلب تفوق الحد الأقصى المسموح به حاليًا مع تابي. يُرجى تخفيض قيمة السلة أو استخدام وسيلة دفع أخرى.',
  order_amount_too_low:
    'قيمة الطلب أقل من الحد الأدنى المطلوب لاستخدام خدمة تابي. يُرجى زيادة قيمة الطلب أو استخدام وسيلة دفع أخرى.',
};

export function toRejectionReason(
  reason: string | null | undefined,
): TabbyRejectionReason {
  return reason && reason in TABBY_REJECTION_MESSAGES
    ? (reason as TabbyRejectionReason)
    : 'not_available';
}

/** سبب غير معروف يُعامل رفضاً عاماً — وهو ما تعرضه تابي نفسها. */
export function tabbyRejectionMessage(reason: string | null | undefined): string {
  return TABBY_REJECTION_MESSAGES[toRejectionReason(reason)];
}

/**
 * جوال سعودي بصيغة واحدة `+9665XXXXXXXX`، أو `null`.
 *
 * تابي ترسل رمز التحقق إلى هذا الرقم في كل عملية، فرقمٌ خاطئ يعني عميلاً
 * عالقاً في صفحتهم. نقبل ما يكتبه الناس فعلاً (٠٥…، ٥…، ٩٦٦…، بمسافات)
 * ونرفض ما ليس جوالاً سعودياً.
 */
export function normalizeSaudiMobile(
  input: string | null | undefined,
): string | null {
  if (!input) return null;
  const digits = input.replace(/[\s()-]/g, '');
  const match = /^(?:\+?966|0)?(5\d{8})$/.exec(digits);
  return match ? `+966${match[1]}` : null;
}
