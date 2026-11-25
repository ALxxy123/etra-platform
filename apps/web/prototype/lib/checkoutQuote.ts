/**
 * تسعيرة السلّة كما يردّها الخادم — أنواع ودوال عرض خالصة، بلا نداء شبكة.
 *
 * ### القاعدة التي يفرضها هذا الملف
 *
 * **الواجهة لا تطرح ولا تضرب.** كانت السلّة تحسب
 * `الإجمالي = سعر الكتالوج − خصم الكوبون` في المتصفّح، فيطابق ما يُحاسَب به
 * صدفةً ما دام الخصم واحداً. وبإدخال خصم الطالب الجامعي — وهو يُحسب على
 * الخادم ولا تعرف الواجهة نسبته — صار الحساب المحلّي يعرض سعراً أعلى مما
 * يُخصم فعلاً. عميل يُحاسَب أقلّ مما رأى لا يشتكي، فالعطب لا يظهر أبداً.
 *
 * لذلك كل رقم هنا يأتي من `POST /payments/quote` كما هو، وهذه الدوال تصف
 * **ماذا يُعرض** لا **كم يساوي**.
 */

/** ما يردّه `POST /payments/quote` و`POST /coupons/preview`. */
export type CheckoutQuote = {
  /** سعر القائمة قبل أي خصم */
  listPrice: number
  studentDiscountPct: number
  studentDiscount: number
  /** المبلغ بعد خصم الطالب — الأساس الذي حُسب عليه الكوبون */
  afterStudent: number
  couponDiscount: number
  /** ما يُحاسَب به العميل فعلاً */
  total: number
  /** `availableMinor` يحضر حين يكون الرصيد نفسه سبب عدم الأهلية. */
  funding?: { totalMinor: string; walletMinor: string; externalMinor: string; eligible: boolean; reason?: string; availableMinor?: string }
  /** حاضر فقط حين يَعِد الخادم هذا الحساب بمكافأة على هذه العملية. */
  cashback?: { rateBps: number; awardMinor: string; capMinor: string | null; delayDays: number }
}

/** Exact presentation for integer halalas, including balances beyond Number precision. */
export function formatWalletMinor(value: string): string {
  if (!/^-?\d+$/.test(value)) return '—'
  const amount = BigInt(value)
  const absolute = amount < 0n ? -amount : amount
  return `${amount < 0n ? '−' : ''}${new Intl.NumberFormat('ar-SA', { numberingSystem: 'latn' }).format(absolute / 100n)}.${(absolute % 100n).toString().padStart(2, '0')}`
}

/** سطر خصم قابل للعرض في ملخّص الطلب. */
export type QuoteLine = { key: string; label: string; amount: number }

/**
 * أسطر الخصم الظاهرة. الخصم الصفري لا يُعرض: سطر «خصم ٠٫٠٠» يوحي بخصم
 * لم يقع.
 */
export function discountLines(quote: CheckoutQuote | null): QuoteLine[] {
  if (!quote) return []
  const lines: QuoteLine[] = []
  if (quote.studentDiscount > 0) {
    lines.push({
      key: 'student',
      label: 'خصم الطالب الجامعي',
      amount: quote.studentDiscount,
    })
  }
  if (quote.couponDiscount > 0) {
    lines.push({
      key: 'coupon',
      label: 'خصم الكوبون',
      amount: quote.couponDiscount,
    })
  }
  return lines
}

/** هل غطّت الخصومات المبلغ كاملاً؟ عندها لا مرور على بوابة الدفع. */
export function isFullyCovered(quote: CheckoutQuote | null): boolean {
  return quote !== null && quote.total === 0
}

/**
 * المبلغ المعروض قبل أن تصل التسعيرة.
 *
 * سعر الكتالوج **قبل أي خصم** لا بعده: عرض رقم مخفَّض خمّنّاه ثم تصحيحه
 * أسوأ من عرض السعر الكامل ثم إنقاصه — الأول يبدو رفعاً للسعر.
 */
export function pendingAmount(catalogPriceSar: number): number {
  return Math.max(0, catalogPriceSar)
}

/**
 * المستحقّ الآن — المصدر الوحيد لما تعرضه صفحة الشراء (الشريط، إعلان التقسيط،
 * بطاقة تابي، اختيار الدفع): تسعيرة الخادم إن وصلت (خصم الطالب والكوبون
 * محسوبان فيها)، وإلا سعر الكتالوج كاملاً (`pendingAmount`). لا طرح هنا.
 *
 * المبلغ عبر البوابة قد يقلّ عنه حين تموّل المحفظة جزءاً (`funding.externalMinor`)؛
 * وتابي لا يُجمع مع المحفظة، فمبلغه هو هذا نفسه.
 */
export function amountDueNow(quote: CheckoutQuote | null, catalogPriceSar: number): number {
  return isCheckoutQuote(quote) ? quote.total : pendingAmount(catalogPriceSar)
}

/** سعر القائمة يُشطب بجوار المستحقّ حين يقلّ عنه — من التسعيرة لا من حساب محلي. */
export function struckListPrice(quote: CheckoutQuote | null): number | null {
  return isCheckoutQuote(quote) && quote.total < quote.listPrice ? quote.listPrice : null
}

/**
 * ردّ تسعيرة صالح الشكل؟ ردٌّ ناقص أو غير متوقَّع (وسيط، نسخة خادم أقدم)
 * يُعامل كأنه لم يصل — يُعرض سعر الكتالوج ويحسم الخادم المستحقّ عند الدفع —
 * بدل أن يصير المبلغ `undefined` فيتعطّل خطّ الشراء.
 */
export function isCheckoutQuote(value: unknown): value is CheckoutQuote {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const { total, listPrice } = value as Record<string, unknown>
  return (
    typeof total === 'number' && Number.isFinite(total) && total >= 0 &&
    typeof listPrice === 'number' && Number.isFinite(listPrice) && listPrice >= total
  )
}
