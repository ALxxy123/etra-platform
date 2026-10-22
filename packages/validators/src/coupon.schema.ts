import { z } from 'zod';
import { partialPatch } from './patch.js';
import { COUPON_SCOPE, COUPON_TYPE, SUBSCRIPTION_PLAN } from '@etra/constants';

/** الرمز يُخزَّن ويُطابَق بأحرف كبيرة، فالمستخدم يكتبه كيفما شاء. */
export const couponCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(3)
  .max(32)
  .regex(/^[A-Z0-9_-]+$/, 'الرمز يقبل الأحرف اللاتينية والأرقام و _ - فقط');

const baseCouponSchema = z.object({
  code: couponCodeSchema,
  description: z.string().trim().max(300).optional(),
  type: z.enum([COUPON_TYPE.PERCENTAGE, COUPON_TYPE.FIXED]),
  value: z.number().positive().max(1_000_000),
  maxDiscount: z.number().positive().max(1_000_000).optional(),
  minAmount: z.number().nonnegative().max(1_000_000).optional(),
  scope: z
    .enum([
      COUPON_SCOPE.ALL,
      COUPON_SCOPE.COURSES,
      COUPON_SCOPE.SUBSCRIPTIONS,
      COUPON_SCOPE.SPECIFIC_COURSES,
    ])
    .default(COUPON_SCOPE.ALL),
  courseIds: z.array(z.string().uuid()).max(200).default([]),
  maxRedemptions: z.number().int().positive().max(1_000_000).optional(),
  maxPerUser: z.number().int().positive().max(1000).default(1),
  startsAt: z.coerce.date().optional(),
  expiresAt: z.coerce.date().optional(),
  isActive: z.boolean().default(true),
});

/**
 * قواعد لا يمكن التعبير عنها بحقل واحد. تُطبَّق على الإنشاء وعلى التحديث
 * (بعد الدمج مع القيم الحالية) حتى لا يصنع تحديث جزئي كوبوناً مستحيلاً.
 */
function checkCouponRules(
  data: {
    type?: string;
    value?: number;
    scope?: string;
    courseIds?: string[];
    startsAt?: Date | null;
    expiresAt?: Date | null;
    maxDiscount?: number | null;
  },
  ctx: z.RefinementCtx,
): void {
  if (data.type === COUPON_TYPE.PERCENTAGE && (data.value ?? 0) > 100) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['value'],
      message: 'نسبة الخصم لا تتجاوز 100%',
    });
  }
  if (data.type === COUPON_TYPE.FIXED && data.maxDiscount !== undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['maxDiscount'],
      message: 'سقف الخصم للنِسَب المئوية فقط',
    });
  }
  if (
    data.scope === COUPON_SCOPE.SPECIFIC_COURSES &&
    (data.courseIds?.length ?? 0) === 0
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['courseIds'],
      message: 'اختر دورة واحدة على الأقل عند تحديد النطاق بدورات بعينها',
    });
  }
  if (data.startsAt && data.expiresAt && data.startsAt >= data.expiresAt) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['expiresAt'],
      message: 'تاريخ الانتهاء يجب أن يلي تاريخ البدء',
    });
  }
}

export const createCouponSchema = baseCouponSchema.superRefine(checkCouponRules);
export type CreateCouponInput = z.infer<typeof createCouponSchema>;

export const updateCouponSchema = partialPatch(baseCouponSchema)
  .superRefine(checkCouponRules);
export type UpdateCouponInput = z.infer<typeof updateCouponSchema>;

/** معاينة الخصم قبل الشراء — نفس المدخلات التي سيُنشأ بها الدفع. */
export const previewCouponSchema = z
  .object({
    code: couponCodeSchema,
    courseId: z.string().uuid().optional(),
    plan: z
      .enum([SUBSCRIPTION_PLAN.MONTHLY, SUBSCRIPTION_PLAN.YEARLY])
      .optional(),
  })
  .refine((v) => Boolean(v.courseId) !== Boolean(v.plan), {
    message: 'حدّد دورة أو خطة اشتراك — لا الاثنين معاً',
  });
export type PreviewCouponInput = z.infer<typeof previewCouponSchema>;

export const listCouponsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().trim().max(64).optional(),
  isActive: z.coerce.boolean().optional(),
});
export type ListCouponsQuery = z.infer<typeof listCouponsQuerySchema>;

/**
 * معاينة كوبون **قبل حفظه** — مسودة النموذج كما كتبها الأدمن، بلا `code`
 * (لا يُفحص رمزٌ لم يُخلق بعد) وبلا حدود استهلاك (صفرية للمسودة).
 */
export const previewDraftCouponSchema = z
  .object({
    type: z.enum([COUPON_TYPE.PERCENTAGE, COUPON_TYPE.FIXED]),
    value: z.number().positive().max(1_000_000),
    maxDiscount: z.number().positive().max(1_000_000).nullable().optional(),
    minAmount: z.number().nonnegative().max(1_000_000).nullable().optional(),
    scope: z
      .enum([
        COUPON_SCOPE.ALL,
        COUPON_SCOPE.COURSES,
        COUPON_SCOPE.SUBSCRIPTIONS,
        COUPON_SCOPE.SPECIFIC_COURSES,
      ])
      .default(COUPON_SCOPE.ALL),
    courseIds: z.array(z.string().uuid()).max(200).default([]),
    startsAt: z.coerce.date().nullable().optional(),
    expiresAt: z.coerce.date().nullable().optional(),
    isActive: z.boolean().default(true),
    /** مبالغ العيّنة التي يُحسب عليها الخصم — ١ إلى ٥ مبالغ. */
    amounts: z
      .array(z.number().positive().max(1_000_000))
      .min(1)
      .max(5)
      .default([100, 330, 500]),
  })
  .superRefine(checkCouponRules);
export type PreviewDraftCouponInput = z.infer<typeof previewDraftCouponSchema>;
