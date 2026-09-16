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

/** الفحص المسبق لتابي — المبلغ يُحسب على الخادم من المعسكر والكوبون. */
export const tabbyEligibilitySchema = z.object({
  courseId: z.string().uuid(),
  couponCode: z.string().trim().min(1).max(64).optional(),
  phone: z
    .string()
    .trim()
    .regex(/^(\+?966|0)?5\d{8}$/, 'رقم جوال سعودي غير صالح')
    .optional(),
});

export class TabbyEligibilityDto extends createZodDto(tabbyEligibilitySchema) {}

/**
 * طلب استرداد من لوحة الأدمن. السبب إلزامي: البوابة تشترطه، وهو أيضاً ما
 * يميّز لاحقاً بين استرداد بطلب العميل واسترداد احتيال في التقارير.
 */
export const refundPaymentSchema = z
  .object({
    reason: z
      .enum(['REQUESTED_BY_CUSTOMER', 'DUPLICATE', 'FRAUDULENT', 'OTHER'])
      .default('REQUESTED_BY_CUSTOMER'),
    note: z.string().max(512).optional(),
    /**
     * تجاوز ضوابط الاسترداد (المهلة، وانطلاق المعسكر) للحالات الإدارية
     * الاستثنائية كإلغاء المعسكر من طرفنا. لا يمسّ سحبَ الوصول: كل استرداد
     * ناجح يسحب وصول الطالب، بتجاوز أو بغيره.
     */
    override: z.boolean().default(false),
    /**
     * رقم مرجع التحويل العكسي — إلزامي لدفعة `OFFLINE` وحدها، ويُفرض في
     * الخدمة حيث يُعرف مزوّد الدفعة. المال أُعيد في البنك خارج المنصة،
     * والمنصة تسجّل ما حدث لا تُحدثه.
     */
    reverseReference: z.string().trim().min(3).max(128).optional(),
  })
  /*
   * الملاحظة تُفرض هنا **وفي الخدمة** معاً. هذا ليس تكراراً عبثياً: الرفض عند
   * الحدّ يعطي الأدمن رسالة حقل واضحة، والفحص في الخدمة يحمي كل مُنادٍ آخر
   * (اختبار، سكربت، مسار مستقبلي) من تجاوزٍ يدخل الدفتر بلا سبب.
   */
  .refine((body) => !body.override || Boolean(body.note?.trim()), {
    path: ['note'],
    message: 'تجاوز ضوابط الاسترداد يتطلّب ملاحظة توضّح السبب.',
  });

export class RefundPaymentDto extends createZodDto(refundPaymentSchema) {}
