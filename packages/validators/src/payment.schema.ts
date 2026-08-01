import { z } from 'zod';
import { SUBSCRIPTION_PLAN } from '@etra/constants';
import { couponCodeSchema } from './coupon.schema.js';

/** بدء دفع لمرة واحدة لدورة */
export const createCoursePaymentSchema = z.object({
  courseId: z.string().uuid(),
  ambassadorCode: z.string().trim().min(3).max(32).optional(),
  couponCode: couponCodeSchema.optional(),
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
