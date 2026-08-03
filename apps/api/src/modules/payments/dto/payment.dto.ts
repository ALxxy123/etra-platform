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
