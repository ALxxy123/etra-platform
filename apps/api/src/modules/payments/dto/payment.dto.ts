import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  createCoursePaymentSchema,
  createSubscriptionSchema,
} from '@etra/validators';

export class CreateCoursePaymentDto extends createZodDto(
  createCoursePaymentSchema,
) {}
export class CreateSubscriptionDto extends createZodDto(
  createSubscriptionSchema,
) {}

/**
 * تسعيرة قبل الشراء: دورة **أو** خطة اشتراك، بكوبون اختياري.
 *
 * `refine` لا `union` لأن الرسالة تصل للواجهة كما هي، ورسالة الـunion في zod
 * تعدّد الفروع بالإنجليزية فلا يفهمها المستخدم.
 */
export const quoteSchema = z
  .object({
    courseId: z.string().uuid().optional(),
    plan: z.enum(['MONTHLY', 'YEARLY']).optional(),
    couponCode: z.string().trim().min(1).max(64).optional(),
  })
  .refine((body) => Boolean(body.courseId) !== Boolean(body.plan), {
    message: 'حدّد معسكراً أو خطة اشتراك، لا كليهما',
  });

export class QuoteDto extends createZodDto(quoteSchema) {}

/**
 * طلب استرداد من لوحة الأدمن. السبب إلزامي: البوابة تشترطه، وهو أيضاً ما
 * يميّز لاحقاً بين استرداد بطلب العميل واسترداد احتيال في التقارير.
 */
export const refundPaymentSchema = z.object({
  reason: z
    .enum(['REQUESTED_BY_CUSTOMER', 'DUPLICATE', 'FRAUDULENT', 'OTHER'])
    .default('REQUESTED_BY_CUSTOMER'),
  note: z.string().max(512).optional(),
});

export class RefundPaymentDto extends createZodDto(refundPaymentSchema) {}
