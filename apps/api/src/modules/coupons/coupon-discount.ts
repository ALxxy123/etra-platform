import { COUPON_SCOPE, COUPON_TYPE } from '@etra/constants';

/**
 * حساب الخصم والتحقق من الصلاحية — دوال خالصة بلا قاعدة بيانات، فكل
 * الحالات الحدّية (سقف، تقريب، نافذة زمنية) قابلة للاختبار مباشرة.
 */

export type DiscountableCoupon = {
  type: string;
  value: number;
  maxDiscount: number | null;
  minAmount: number | null;
  scope: string;
  courseIds: string[];
  maxRedemptions: number | null;
  maxPerUser: number;
  redemptionCount: number;
  startsAt: Date | null;
  expiresAt: Date | null;
  isActive: boolean;
};

/**
 * `amount` هو المبلغ **بعد خصم الطالب** (أساس الكوبون). `listAmount` سعر
 * القائمة قبله — اختياري، ويحتاجه الكوبون الشخصي وحده ليعرف ما خُصم مسبقاً.
 */
export type PurchaseContext =
  | { kind: 'course'; courseId: string; amount: number; listAmount?: number }
  | { kind: 'subscription'; amount: number; listAmount?: number };

export type CouponRejection =
  | 'INACTIVE'
  | 'NOT_STARTED'
  | 'EXPIRED'
  | 'EXHAUSTED'
  | 'USER_LIMIT'
  | 'SCOPE_MISMATCH'
  | 'BELOW_MIN_AMOUNT';

export const COUPON_REJECTION_MESSAGES: Record<CouponRejection, string> = {
  INACTIVE: 'هذا الكوبون غير مفعّل',
  NOT_STARTED: 'لم يبدأ سريان هذا الكوبون بعد',
  EXPIRED: 'انتهت صلاحية هذا الكوبون',
  EXHAUSTED: 'استُنفد عدد مرات استخدام هذا الكوبون',
  USER_LIMIT: 'استخدمت هذا الكوبون بالحد المسموح لك',
  SCOPE_MISMATCH: 'هذا الكوبون لا ينطبق على هذا الشراء',
  BELOW_MIN_AMOUNT: 'قيمة الشراء أقل من الحد الأدنى لهذا الكوبون',
};

/** ريالات بدقّة هللتين — يمنع تراكم أخطاء الفاصلة العائمة في الفواتير. */
export function roundSar(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * سبب رفض الكوبون، أو null إن كان صالحاً.
 * @param userRedemptions عدد مرات استخدام هذا المستخدم للكوبون سابقاً
 */
export function findRejection(
  coupon: DiscountableCoupon,
  context: PurchaseContext,
  userRedemptions: number,
  now: Date = new Date(),
): CouponRejection | null {
  if (!coupon.isActive) return 'INACTIVE';
  if (coupon.startsAt && now < coupon.startsAt) return 'NOT_STARTED';
  if (coupon.expiresAt && now >= coupon.expiresAt) return 'EXPIRED';

  if (
    coupon.maxRedemptions !== null &&
    coupon.redemptionCount >= coupon.maxRedemptions
  ) {
    return 'EXHAUSTED';
  }
  if (userRedemptions >= coupon.maxPerUser) return 'USER_LIMIT';

  if (!matchesScope(coupon, context)) return 'SCOPE_MISMATCH';

  if (coupon.minAmount !== null && context.amount < coupon.minAmount) {
    return 'BELOW_MIN_AMOUNT';
  }

  return null;
}

function matchesScope(
  coupon: DiscountableCoupon,
  context: PurchaseContext,
): boolean {
  switch (coupon.scope) {
    case COUPON_SCOPE.ALL:
      return true;
    case COUPON_SCOPE.COURSES:
      return context.kind === 'course';
    case COUPON_SCOPE.SUBSCRIPTIONS:
      return context.kind === 'subscription';
    case COUPON_SCOPE.SPECIFIC_COURSES:
      return (
        context.kind === 'course' && coupon.courseIds.includes(context.courseId)
      );
    default:
      // نطاق غير معروف (أُضيف في نسخة أحدث) — نرفض بدل أن نمنح خصماً بالخطأ
      return false;
  }
}

/**
 * قيمة الخصم بالريال. لا تتجاوز المبلغ نفسه أبداً، فلا ينتج مبلغ سالب.
 * النسبة تُقيَّد بـ maxDiscount إن وُجد.
 */
export function computeDiscount(
  coupon: DiscountableCoupon,
  amount: number,
): number {
  if (amount <= 0) return 0;

  let discount =
    coupon.type === COUPON_TYPE.PERCENTAGE
      ? (amount * coupon.value) / 100
      : coupon.value;

  if (
    coupon.type === COUPON_TYPE.PERCENTAGE &&
    coupon.maxDiscount !== null &&
    discount > coupon.maxDiscount
  ) {
    discount = coupon.maxDiscount;
  }

  return roundSar(Math.min(discount, amount));
}

/** المبلغ النهائي بعد الخصم — صفر يعني شراء مجاني بلا مرور على البوابة. */
export function applyDiscount(
  coupon: DiscountableCoupon,
  amount: number,
): { discount: number; finalAmount: number } {
  const discount = computeDiscount(coupon, amount);
  return { discount, finalAmount: roundSar(amount - discount) };
}

/**
 * خصم كوبون السفير الشخصي.
 *
 * السياسة الافتراضية: **لا يُجمع** مع خصم الطالب الجامعي — يحصل السفير على
 * الأفضل منهما لا على مجموعهما. فالهدف أن يبلغ إجمالي الخصم نسبة الكوبون من
 * **سعر القائمة**: ما خصمه الطالب مسبقاً يُطرح من حصّة الكوبون، وإن كان خصم
 * الطالب أكبر أصلاً فحصّة الكوبون صفر والسعر لا يرتفع.
 *
 * `combineWithStudent` (إعداد صريح من الإدارة) يعيد السلوك العام للكوبونات:
 * النسبة على المبلغ بعد خصم الطالب.
 */
export function computePersonalDiscount(
  coupon: DiscountableCoupon,
  context: { amount: number; listAmount?: number },
  combineWithStudent: boolean,
): number {
  if (combineWithStudent) return computeDiscount(coupon, context.amount);
  if (context.amount <= 0) return 0;
  const list = Math.max(context.listAmount ?? context.amount, context.amount);
  const alreadyDiscounted = roundSar(list - context.amount);
  const target = computeDiscount(coupon, list);
  return roundSar(Math.min(Math.max(0, target - alreadyDiscounted), context.amount));
}
