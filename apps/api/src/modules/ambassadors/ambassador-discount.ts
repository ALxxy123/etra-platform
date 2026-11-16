import { randomInt } from 'node:crypto';

/**
 * خصم السفير الشخصي — القواعد النقيّة (تُختبر بلا قاعدة).
 *
 * الكود كوبون حقيقي في جدول `coupons` (نوع `AMBASSADOR_PERSONAL`)، فلا نظام
 * خصومات موازٍ: يمرّ بنفس الحجز والاستهلاك والفاتورة والاسترداد. ما يضيفه هذا
 * الملف: شكل الكود وتوليده، وحالة العرض.
 */

export const PERSONAL_DISCOUNT_PREFIX = 'ETRA-AMB-';

/**
 * أبجدية بلا أحرف ملتبسة (لا 0/O ولا 1/I/L): الكود يُنسخ ويُكتب باليد.
 * ٣١ رمزاً × ٨ خانات ≈ ٨٫٥×١٠¹¹ احتمالاً — والتخمين لا يفيد أصلاً لأن الكود
 * مربوط بحساب صاحبه.
 */
export const PERSONAL_DISCOUNT_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const PERSONAL_DISCOUNT_RANDOM_LENGTH = 8;

export const PERSONAL_DISCOUNT_PATTERN = new RegExp(
  `^${PERSONAL_DISCOUNT_PREFIX}[${PERSONAL_DISCOUNT_ALPHABET}]{${PERSONAL_DISCOUNT_RANDOM_LENGTH}}$`,
);

/**
 * `ETRA-AMB-XXXXXXXX` بمولّد عشوائي آمن (`crypto.randomInt` بلا انحياز).
 * لا يدخل فيه معرّف المستخدم ولا أي تسلسل يمكن استنتاجه.
 */
export function generatePersonalDiscountCode(
  pick: (maxExclusive: number) => number = randomInt,
): string {
  let random = '';
  for (let i = 0; i < PERSONAL_DISCOUNT_RANDOM_LENGTH; i++) {
    random += PERSONAL_DISCOUNT_ALPHABET[pick(PERSONAL_DISCOUNT_ALPHABET.length)];
  }
  return `${PERSONAL_DISCOUNT_PREFIX}${random}`;
}

/** حدّ «بلا حدّ» لمرات الاستخدام — نفس القيمة التي تستعملها معاينة المسودة. */
export const UNLIMITED_USES = 1_000_000;

/** `0` في الإعداد يعني بلا حدّ. */
export function usesLimit(maxUses: number): number {
  return maxUses > 0 ? Math.floor(maxUses) : UNLIMITED_USES;
}

export type PersonalDiscountStatus =
  | 'ACTIVE'
  /** العضوية موقوفة أو منتهية — يعود الكود تلقائياً بإعادة التفعيل. */
  | 'MEMBERSHIP_INACTIVE'
  /** عطّلته الإدارة لهذا السفير. */
  | 'DISABLED'
  | 'EXPIRED'
  | 'NOT_STARTED'
  /** الميزة موقوفة للجميع من إعدادات البرنامج. */
  | 'PROGRAM_DISABLED';

export const PERSONAL_DISCOUNT_STATUS_TEXT: Record<PersonalDiscountStatus, string> = {
  ACTIVE: 'فعّال',
  MEMBERSHIP_INACTIVE: 'متوقف — العضوية غير نشطة',
  DISABLED: 'معطّل من الإدارة',
  EXPIRED: 'منتهي الصلاحية',
  NOT_STARTED: 'لم يبدأ بعد',
  PROGRAM_DISABLED: 'الميزة متوقفة مؤقتاً',
};

/** حالة الكود كما تُعرض — وهي نفسها ما يحكم قبوله عند الدفع. */
export function personalDiscountStatus(
  input: {
    programEnabled: boolean;
    membershipActive: boolean;
    isActive: boolean;
    startsAt: Date | null;
    expiresAt: Date | null;
  },
  now: Date = new Date(),
): PersonalDiscountStatus {
  if (!input.programEnabled) return 'PROGRAM_DISABLED';
  if (!input.membershipActive) return 'MEMBERSHIP_INACTIVE';
  if (!input.isActive) return 'DISABLED';
  if (input.startsAt && now < input.startsAt) return 'NOT_STARTED';
  if (input.expiresAt && now >= input.expiresAt) return 'EXPIRED';
  return 'ACTIVE';
}

export const PERSONAL_DISCOUNT_REJECTIONS = {
  NOT_OWNER:
    'هذا الكود شخصي لصاحبه ولا يمكن استخدامه من حساب آخر.',
  MEMBERSHIP_INACTIVE:
    'خصم السفير متوقف لأن عضويتك في برنامج السفراء غير نشطة حالياً.',
  PROGRAM_DISABLED: 'خصم السفراء الشخصي متوقف مؤقتاً.',
} as const;
