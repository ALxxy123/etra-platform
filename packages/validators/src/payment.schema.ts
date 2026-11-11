import { z } from 'zod';
import { SUBSCRIPTION_PLAN } from '@etra/constants';
import { couponCodeSchema } from './coupon.schema.js';

/** بدء دفع لمرة واحدة لدورة */
export const createCoursePaymentSchema = z.object({
  courseId: z.string().uuid(),
  ambassadorCode: z.string().trim().min(3).max(32).optional(),
  couponCode: couponCodeSchema.optional(),
  checkoutWhatsAppReminder: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  useWallet: z.boolean().optional(),
  /** Quote total bound to this purchase; all amounts are still recomputed by the server. */
  expectedTotalMinor: z.string().regex(/^(0|[1-9]\d{0,18})$/).optional(),
  /** Wallet share shown to the buyer. Older clients send only the total. */
  expectedWalletMinor: z.string().regex(/^(0|[1-9]\d{0,18})$/).optional(),
  /** طريقة الدفع — غيابها يعني البطاقة كما كان */
  method: z.enum(['card', 'tabby']).optional(),
  /** جوال المشتري لتابي حين لا يكون في حسابه (تُرسل إليه رموز التحقق) */
  phone: z
    .string()
    .trim()
    .regex(/^(\+?966|0)?5\d{8}$/, 'رقم جوال سعودي غير صالح')
    .optional(),
});
export type CreateCoursePaymentInput = z.infer<
  typeof createCoursePaymentSchema
>;

/** بدء اشتراك (شهري/سنوي) */
export const createSubscriptionSchema = z.object({
  plan: z.enum([SUBSCRIPTION_PLAN.MONTHLY, SUBSCRIPTION_PLAN.YEARLY]),
  ambassadorCode: z.string().trim().min(3).max(32).optional(),
  couponCode: couponCodeSchema.optional(),
});
export type CreateSubscriptionInput = z.infer<
  typeof createSubscriptionSchema
>;

/** Webhook من Moyasar */
export const moyasarWebhookSchema = z.object({
  id: z.string(),
  status: z.string(),
  amount: z.number(),
  currency: z.string(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type MoyasarWebhookInput = z.infer<typeof moyasarWebhookSchema>;
