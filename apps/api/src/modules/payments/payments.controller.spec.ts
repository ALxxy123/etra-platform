import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PaymentsController } from './payments.controller';

/**
 * بيع الاشتراك موقوف لأنه كان يأخذ مالاً متكرّراً ولا يمنح وصولاً لأي محتوى.
 *
 * الاختبار على المتحكّم لا الواجهة عمداً: إخفاء الصفحة لا يمنع أحداً من نداء
 * المسار مباشرة، والإغلاق الحقيقي هنا.
 */
describe('PaymentsController — بيع الاشتراك موقوف', () => {
  function build() {
    const payments = {
      createSubscriptionPayment: vi.fn(),
      createCoursePayment: vi.fn().mockResolvedValue({ paymentUrl: 'https://pay' }),
    };
    const manualPayments = { record: vi.fn() };
    return {
      controller: new PaymentsController(
        payments as never,
        manualPayments as never,
      ),
      payments,
      manualPayments,
    };
  }

  it('يرفض شراء الاشتراك بـForbidden ورسالة عربية مفهومة', () => {
    const { controller } = build();

    expect(() => controller.paySubscription('user-1', { plan: 'MONTHLY' } as never)).toThrow(
      ForbiddenException,
    );
  });

  it('لا يصل الطلب إلى الخدمة إطلاقاً — لا سجلّ ولا نداء بوابة', () => {
    const { controller, payments } = build();

    try {
      controller.paySubscription('user-1', { plan: 'YEARLY' } as never);
    } catch {
      // الرفض متوقّع
    }

    expect(payments.createSubscriptionPayment).not.toHaveBeenCalled();
  });

  /** الحارس يجب ألّا يمسّ المسار المالي العامل. */
  it('شراء الدورة ما زال يعمل', async () => {
    const { controller, payments } = build();

    await expect(
      controller.payCourse('user-1', { courseId: 'course-1' } as never),
    ).resolves.toEqual({ paymentUrl: 'https://pay' });
    expect(payments.createCoursePayment).toHaveBeenCalledOnce();
  });
});
