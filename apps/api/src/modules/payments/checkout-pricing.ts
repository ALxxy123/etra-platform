import { computeDiscount, roundSar, type DiscountableCoupon } from '../coupons/coupon-discount';

/**
 * الحساب الوحيد لما يدفعه العميل — دالة خالصة بلا قاعدة بيانات ولا Nest.
 *
 * ### لماذا تجميع الحساب في مكان واحد
 *
 * كان المبلغ يُطرح في أربعة مواضع: `createCoursePayment` و
 * `createSubscriptionPayment` و`CouponsService.preview`، **والسلّة في
 * المتصفّح** (`publicScreens.tsx`). الأربعة تتّفق اليوم صدفةً لأن الخصم واحد
 * ومصدر السعر واحد. ولحظة وجود خصم ثانٍ (خصم الطالب الجامعي) ينكسر الاتفاق:
 * السلّة تعرض `سعر − كوبون` بينما يُحاسَب العميل
 * `(سعر − خصم الطالب) − كوبون` — أي أن العميل يرى رقماً ويُخصم منه آخر.
 *
 * فالترتيب مثبَّت هنا وحده، ولا يطرح أحد غيرها.
 *
 * ### الترتيب ولماذا هو كذلك
 *
 * `الإجمالي = (سعر القائمة − خصم الطالب) − خصم الكوبون`
 *
 * خصم الطالب أولاً لأنه صفة في الحساب لا عرض تسويقي: هو السعر الحقيقي لهذا
 * المشتري، والكوبون عرضٌ يُطبَّق على سعره هو.
 *
 * ⚠️ **أثر مقصود:** `minAmount` و`maxDiscount` في الكوبون صارا يُقاسان على
 * المبلغ **بعد** خصم الطالب. فكوبون بحدّ أدنى ١٠٠ ريال على دورة بـ١١٠ يُرفض
 * للطالب الموثَّق (٨٨ بعد خصمه) ويُقبل لغيره. هذا سلوك جديد مقصود لا عيب،
 * ويحرسه اختبار باسم صريح في `checkout-pricing.spec.ts`.
 */

export type PriceBreakdown = {
  /** سعر القائمة قبل أي خصم — ما يُحفظ في `Payment.originalAmount`. */
  listPrice: number;
  /** نسبة خصم الطالب وقت الشراء، لقطةً لا مرجعاً للإعداد الحالي. */
  studentDiscountPct: number;
  studentDiscount: number;
  /** المبلغ بعد خصم الطالب — وهو **الأساس الذي يُحسب عليه الكوبون**. */
  afterStudent: number;
  couponDiscount: number;
  /** ما يُحاسَب به العميل فعلاً. */
  total: number;
};

/** نتيجة الخطوة الأولى: ما قبل الكوبون. */
export type StudentCut = Pick<
  PriceBreakdown,
  'listPrice' | 'studentDiscountPct' | 'studentDiscount' | 'afterStudent'
>;

/**
 * الخطوة الأولى: خصم الطالب من سعر القائمة.
 *
 * تُستدعى **قبل** التحقق من الكوبون لأن `afterStudent` هو الأساس الذي يُقاس
 * عليه `minAmount` ويُحسب عليه الخصم — فلا يمكن حلّ الكوبون قبل معرفتها.
 */
export function studentCut(listPrice: number, studentPct: number | null): StudentCut {
  const price = roundSar(Math.max(0, listPrice));

  // نسبة خارج [0,100] تُقصّ بدل أن تُنتج مبلغاً سالباً أو خصماً يتجاوز السعر.
  // الإعداد مقيَّد بـzod أصلاً، لكن هذه الدالة لا تفترض حسن نيّة مُناديها.
  const pct = Math.min(100, Math.max(0, studentPct ?? 0));
  const discount = pct > 0 ? roundSar((price * pct) / 100) : 0;

  return {
    listPrice: price,
    studentDiscountPct: pct,
    studentDiscount: discount,
    afterStudent: roundSar(price - discount),
  };
}

/**
 * الخطوة الثانية: طرح خصم الكوبون كما حسبته `CouponsService` على
 * `cut.afterStudent`. تمرير خصم حُسب على أساس آخر يكسر الثابتة
 * `listPrice = studentDiscount + couponDiscount + total`.
 */
export function finalize(cut: StudentCut, couponDiscount: number): PriceBreakdown {
  const discount = roundSar(Math.min(Math.max(0, couponDiscount), cut.afterStudent));
  return {
    ...cut,
    couponDiscount: discount,
    total: roundSar(Math.max(0, cut.afterStudent - discount)),
  };
}

/**
 * الخطوتان معاً حين يكون الكوبون بين يديك ككائن — تستعملها المعاينة
 * والاختبارات. الترتيب كلّه موصوف هنا في نداء واحد.
 */
export function buildBreakdown(input: {
  listPrice: number;
  /** `null` أو `0` يعني لا خصم طالب — المسار الافتراضي لغير الموثَّقين. */
  studentPct: number | null;
  /** الكوبون بعد التحقق من صلاحيته، أو `null` إن لم يُقدَّم كوبون. */
  coupon: DiscountableCoupon | null;
}): PriceBreakdown {
  const cut = studentCut(input.listPrice, input.studentPct);
  return finalize(cut, input.coupon ? computeDiscount(input.coupon, cut.afterStudent) : 0);
}
