import { describe, expect, it, vi } from 'vitest';
import { PaymentsService } from './payments.service';
import type { VerifiedWebhook } from './providers/payment-provider.interface';

/** دفعة اشتراك مدفوعة أصلاً — نقطة انطلاق كل سيناريوهات التجديد */
function paidSubscriptionPayment(metadata: Record<string, unknown> = {}) {
  return {
    id: 'etra-payment-1',
    userId: 'user-1',
    type: 'SUBSCRIPTION',
    status: 'PAID',
    provider: 'STREAMPAY',
    amount: 49,
    currency: 'SAR',
    subscriptionId: 'sub-etra-1',
    metadata,
  };
}

function buildService(options: {
  verified: Partial<VerifiedWebhook>;
  payment?: unknown;
  existingRenewal?: unknown;
}) {
  const paymentCreate = vi.fn().mockImplementation(({ data }) =>
    Promise.resolve({ ...data, id: 'renewal-payment-1' }),
  );
  const paymentUpdate = vi.fn().mockResolvedValue({});
  const prisma = {
    payment: {
      findUnique: vi.fn().mockResolvedValue(options.payment ?? null),
      // الدفعة الأصلية تُلتقط عبر findUnique (metadata.paymentId)؛
      // findFirst هنا = فحص تكرار فاتورة التجديد فقط
      findFirst: vi.fn().mockResolvedValue(options.existingRenewal ?? null),
      create: paymentCreate,
      update: paymentUpdate,
    },
  };
  const subscriptions = {
    renew: vi.fn().mockResolvedValue({}),
    linkProviderSubscription: vi.fn().mockResolvedValue(undefined),
    findByProviderSubscriptionId: vi.fn().mockResolvedValue(null),
    cancelFromProvider: vi.fn().mockResolvedValue({}),
  };
  const notifications = { create: vi.fn().mockResolvedValue({}) };
  const enrollments = {
    enrollAfterPayment: vi.fn().mockResolvedValue({}),
    revokeAfterRefund: vi.fn().mockResolvedValue(undefined),
  };
  const provider = {
    name: 'STREAMPAY',
    verifyWebhook: vi.fn().mockResolvedValue({
      providerPaymentId: 'pay_x',
      status: 'paid',
      amount: 49,
      metadata: { paymentId: 'etra-payment-1' },
      ...options.verified,
    } satisfies VerifiedWebhook),
  };

  const service = new PaymentsService(
    prisma as never,
    { get: () => undefined } as never,
    provider as never,
    enrollments as never,
    subscriptions as never,
    { recordReferral: vi.fn() } as never,
    notifications as never,
    { isConfigured: true, send: vi.fn().mockResolvedValue(true) } as never,
    { issueForPayment: vi.fn().mockResolvedValue(null) } as never,
  );

  return {
    service,
    prisma,
    subscriptions,
    enrollments,
    notifications,
    paymentCreate,
    paymentUpdate,
  };
}

describe('PaymentsService.handleWebhook — تجديد الاشتراك', () => {
  it('لا يعتبر فاتورة الشراء الأولى تجديداً، بل يثبّت معرّفها على الدفعة', async () => {
    const { service, paymentCreate, paymentUpdate, subscriptions } = buildService({
      verified: {
        eventType: 'INVOICE_COMPLETED',
        providerInvoiceId: 'inv_1',
        providerSubscriptionId: 'sp_sub_1',
      },
      payment: paidSubscriptionPayment(),
    });

    await service.handleWebhook('{}', 'sig');

    expect(paymentCreate).not.toHaveBeenCalled();
    expect(subscriptions.renew).not.toHaveBeenCalled();
    expect(paymentUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metadata: expect.objectContaining({ invoiceId: 'inv_1' }),
        }),
      }),
    );
    // يربط معرّف الاشتراك لدى البوابة لمطابقة الأحداث القادمة
    expect(subscriptions.linkProviderSubscription).toHaveBeenCalledWith(
      'sub-etra-1',
      'sp_sub_1',
    );
  });

  it('فاتورة لاحقة بمعرّف مختلف = تجديد: دفعة جديدة + تمديد الاشتراك + إشعار', async () => {
    const periodEnd = new Date('2026-09-01T00:00:00.000Z');
    const { service, paymentCreate, subscriptions, notifications } = buildService({
      verified: {
        eventType: 'INVOICE_COMPLETED',
        providerInvoiceId: 'inv_2',
        providerSubscriptionId: 'sp_sub_1',
        periodEnd,
        amount: 49,
      },
      payment: paidSubscriptionPayment({ invoiceId: 'inv_1' }),
    });

    await service.handleWebhook('{}', 'sig');

    expect(paymentCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'PAID',
          type: 'SUBSCRIPTION',
          subscriptionId: 'sub-etra-1',
          moyasarPaymentId: 'inv_2',
        }),
      }),
    );
    expect(subscriptions.renew).toHaveBeenCalledWith(
      'sub-etra-1',
      periodEnd,
      'sp_sub_1',
    );
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'تم تجديد اشتراكك' }),
    );
  });

  it('لا يكرّر التجديد عند إعادة إرسال نفس فاتورة التجديد', async () => {
    const { service, paymentCreate, subscriptions } = buildService({
      verified: {
        eventType: 'INVOICE_COMPLETED',
        providerInvoiceId: 'inv_2',
        providerSubscriptionId: 'sp_sub_1',
      },
      payment: paidSubscriptionPayment({ invoiceId: 'inv_1' }),
      existingRenewal: { id: 'renewal-payment-1', moyasarPaymentId: 'inv_2' },
    });

    await service.handleWebhook('{}', 'sig');

    expect(paymentCreate).not.toHaveBeenCalled();
    expect(subscriptions.renew).not.toHaveBeenCalled();
  });

  it('PAYMENT_REFUNDED يسحب التسجيل ويعلّم الدفعة REFUNDED', async () => {
    const { service, prisma, enrollments, notifications, paymentUpdate } =
      buildService({
        verified: {
          eventType: 'PAYMENT_REFUNDED',
          status: 'refunded',
          providerInvoiceId: 'inv_9',
        },
        payment: {
          id: 'etra-payment-2',
          userId: 'user-1',
          type: 'ONE_TIME',
          status: 'PAID',
          provider: 'STREAMPAY',
          amount: 499,
          currency: 'SAR',
          courseId: 'course-1',
          metadata: {},
        },
      });

    await service.handleWebhook('{}', 'sig');

    expect(paymentUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'REFUNDED' }),
      }),
    );
    expect(enrollments.revokeAfterRefund).toHaveBeenCalledWith(
      'user-1',
      'course-1',
    );
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'تم استرداد مبلغ دفعتك' }),
    );
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('لا يكرّر الاسترداد لدفعة مستردّة أصلاً', async () => {
    const { service, paymentUpdate, enrollments } = buildService({
      verified: { eventType: 'PAYMENT_REFUNDED', status: 'refunded' },
      payment: {
        id: 'etra-payment-2',
        userId: 'user-1',
        type: 'ONE_TIME',
        status: 'REFUNDED',
        provider: 'STREAMPAY',
        amount: 499,
        currency: 'SAR',
        courseId: 'course-1',
        metadata: {},
      },
    });

    await service.handleWebhook('{}', 'sig');

    expect(paymentUpdate).not.toHaveBeenCalled();
    expect(enrollments.revokeAfterRefund).not.toHaveBeenCalled();
  });

  it('SUBSCRIPTION_CANCELED يلغي الاشتراك المطابق ولا يلمس الدفعات', async () => {
    const { service, subscriptions, notifications, paymentCreate } = buildService({
      verified: {
        eventType: 'SUBSCRIPTION_CANCELED',
        status: 'pending',
        providerSubscriptionId: 'sp_sub_1',
        metadata: {},
      },
    });
    subscriptions.findByProviderSubscriptionId.mockResolvedValue({
      id: 'sub-etra-1',
      userId: 'user-1',
      status: 'ACTIVE',
    });

    await service.handleWebhook('{}', 'sig');

    expect(subscriptions.cancelFromProvider).toHaveBeenCalledWith('sub-etra-1');
    expect(paymentCreate).not.toHaveBeenCalled();
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'SUBSCRIPTION' }),
    );
  });
});
