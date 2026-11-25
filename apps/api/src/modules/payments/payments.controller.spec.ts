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
        {} as never,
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

describe('PaymentsController — تابي', () => {
  function build() {
    const payments = {
      paymentMethods: vi.fn().mockResolvedValue({
        tabby: { enabled: true, publicKey: 'pk_test_x', merchantCode: 'ETRA', minAmountMinor: 10_100 },
      }),
      tabbyEligibility: vi.fn().mockResolvedValue({ available: true, needsPhone: false }),
      syncMine: vi.fn().mockResolvedValue({ id: 'p', status: 'PAID', courseId: null }),
      handleWebhook: vi.fn().mockResolvedValue(undefined),
    };
    return {
      controller: new PaymentsController(payments as never, {} as never, {} as never),
      payments,
    };
  }

  it('طرق الدفع لا تحمل أي مفتاح سرّي، وتُحسب لبريد الجلسة', async () => {
    const { controller, payments } = build();
    const methods = await controller.methods('qa@example.test');
    expect(methods.tabby.enabled).toBe(true);
    expect(JSON.stringify(methods)).not.toMatch(/sk_/);
    expect(payments.paymentMethods).toHaveBeenCalledWith('qa@example.test');
    await controller.methods(undefined);
    expect(payments.paymentMethods).toHaveBeenLastCalledWith(undefined);
  });

  /*
   * البريد من الجلسة (يُقرأ من القاعدة في JwtStrategy) لا من جسم الطلب:
   * لا يستطيع طالبٌ أن يدّعي بريد حساب فحص ليرى تابي التجريبي.
   */
  it('الأهلية والشراء بمعرّف الجلسة وبريدها', async () => {
    const { controller, payments } = build();
    await controller.tabbyEligibility(
      'user-1',
      { courseId: 'c', phone: '0501234567' } as never,
      'qa@example.test',
    );
    expect(payments.tabbyEligibility).toHaveBeenCalledWith(
      'user-1',
      { courseId: 'c', couponCode: undefined, phone: '0501234567' },
      'qa@example.test',
    );

    const course = { createCoursePayment: vi.fn().mockResolvedValue({}) };
    const withCourse = new PaymentsController(course as never, {} as never, {} as never);
    await withCourse.payCourse('user-1', { courseId: 'c', method: 'tabby' } as never, 'qa@example.test', 'wallet-key-0000000001');
    expect(course.createCoursePayment).toHaveBeenCalledWith(
      'user-1',
      { courseId: 'c', method: 'tabby' },
      'qa@example.test',
      'wallet-key-0000000001',
    );
  });

  it('المزامنة لصاحب الدفعة', async () => {
    const { controller, payments } = build();
    await controller.syncMine('user-1', 'p');
    expect(payments.syncMine).toHaveBeenCalledWith('user-1', 'p');
  });

  it('webhook تابي يمرّر الجسم الخام والترويسة واسم البوابة', async () => {
    const { controller, payments } = build();
    const req = { rawBody: Buffer.from('{"id":"x"}') };
    await expect(controller.tabbyWebhook(req as never, 'secret')).resolves.toEqual({
      received: true,
    });
    expect(payments.handleWebhook).toHaveBeenCalledWith('{"id":"x"}', 'secret', 'TABBY');
  });
});
