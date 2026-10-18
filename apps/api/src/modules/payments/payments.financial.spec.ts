import { describe, expect, it, vi } from 'vitest';
import type { Payment } from '@prisma/client';
import { AmbassadorsService } from '../ambassadors/ambassadors.service';
import { PaymentsService } from './payments.service';
import { fakeCheckoutSessions } from './checkout-sessions.test-doubles';
import { GatewayRequestRejectedError } from './providers/gateway-errors';
import type { VerifiedWebhook } from './providers/payment-provider.interface';

function checkoutHarness(listPrice = 100, discount = 0) {
  let current: { status: Payment['status']; metadata: Record<string, unknown> } | null = null;
  const course = {
    id: 'course-1',
    title: 'Course',
    price: listPrice,
    mentorId: 'mentor-1',
    isFree: false,
    kind: 'COURSE',
  };
  const prisma = {
    course: {
      findFirst: vi.fn().mockResolvedValue(course),
      findUnique: vi.fn().mockResolvedValue(course),
    },
    payment: {
      create: vi.fn().mockImplementation(
        async ({ data }) =>
          (current = {
            id: 'payment-1',
            settlementPending: false,
            accessGrantedAt: null,
            receiptSentAt: null,
            paidAt: null,
            ...data,
          }),
      ),
      findUnique: vi.fn().mockImplementation(async () => current),
      // Settlement looks for another PAID purchase of the same course (overlap check).
      findFirst: vi.fn().mockResolvedValue(null),
      update: vi
        .fn()
        .mockImplementation(
          async ({ data }) => (current = { ...current, ...data }),
        ),
    },
    user: { findUnique: vi.fn().mockResolvedValue(null) },
    paymentRefundAudit: { create: vi.fn().mockResolvedValue({}) },
  };
  const provider = {
    name: 'STREAMPAY',
    minAmount: 1,
    createPayment: vi
      .fn()
      .mockResolvedValue({
        providerPaymentId: 'link-1',
        paymentUrl: 'https://pay.test/link-1',
      }),
    verifyWebhook: vi.fn<() => Promise<VerifiedWebhook>>().mockResolvedValue({
      providerPaymentId: 'provider-payment-1',
      verifiedPaymentId: 'provider-payment-1',
      providerInvoiceId: 'invoice-1',
      providerLinkId: 'link-1',
      status: 'paid',
      amount: listPrice - discount,
      currency: 'SAR',
      metadata: { paymentId: 'payment-1' },
    }),
    refund: vi.fn().mockResolvedValue({}),
  };
  const coupons = {
    reserveInTransaction: vi
      .fn()
      .mockResolvedValue({ coupon: { id: 'coupon-1' }, discount }),
    recordRedemption: vi.fn().mockResolvedValue(undefined),
  };
  const ambassadors = {
    attributionFor: vi.fn().mockResolvedValue('AMB'),
    recordSale: vi.fn().mockResolvedValue(undefined),
    voidSale: vi.fn().mockResolvedValue(undefined),
  };
  const enrollments = {
    hasLiveEnrollment: vi.fn().mockResolvedValue(false),
    enrollAfterPayment: vi.fn().mockResolvedValue({}),
    revokeAfterRefund: vi.fn().mockResolvedValue({ revoked: true }),
    progressSnapshot: vi.fn().mockResolvedValue(null),
  };
  const wallet = {
    creditMentorShare: vi.fn().mockResolvedValue(undefined),
    reverseMentorShare: vi.fn().mockResolvedValue(undefined),
  };
  const service = new PaymentsService(
    prisma as never,
    { get: () => 'https://etra.test' } as never,
    provider as never,
    enrollments as never,
    {} as never,
    ambassadors as never,
    {
      create: vi.fn(),
      notifyAdmins: vi.fn().mockResolvedValue(undefined),
    } as never,
    {} as never,
    { issueForPayment: vi.fn().mockResolvedValue(null) } as never,
    wallet as never,
    coupons as never,
    {
      studentDiscountPct: vi.fn().mockResolvedValue(0),
      mentorSharePct: vi.fn().mockResolvedValue(40),
    } as never,
    {
      ensurePurchasable: vi.fn(),
      noteOversellAtSettlement: vi.fn(),
      hasStarted: vi.fn().mockResolvedValue(false),
    } as never,
    { dispatch: vi.fn() } as never,
    { run: (_id: string, run: () => Promise<unknown>) => run() } as never,
    fakeCheckoutSessions(prisma, coupons) as never,
  );
  const create = (withCoupon = true) =>
    service.createCoursePayment('buyer-1', {
      courseId: course.id,
      ambassadorCode: 'AMB',
      ...(withCoupon ? { couponCode: 'SAVE' } : {}),
    } as never);
  return {
    service,
    provider,
    coupons,
    ambassadors,
    wallet,
    enrollments,
    prisma,
    create,
    current: () => current!,
  };
}

describe('collected checkout value', () => {
  it.each([true, false])(
    'waives a sub-riyal remainder without revenue or commissions (coupon: %s)',
    async (withCoupon) => {
      const h = checkoutHarness(withCoupon ? 1 : 0.5, withCoupon ? 0.5 : 0);
      const { payment } = await h.create(withCoupon);
      expect(payment).toMatchObject({
        status: 'PAID',
        amount: 0,
        mentorShareAmount: 0,
        originalAmount: withCoupon ? 1 : 0.5,
        metadata: { gatewayWaived: true, waivedAmount: 0.5 },
      });
      expect(h.provider.createPayment).not.toHaveBeenCalled();
      expect(h.enrollments.enrollAfterPayment).toHaveBeenCalledOnce();
      expect(h.wallet.creditMentorShare).not.toHaveBeenCalled();
      expect(h.ambassadors.recordSale).not.toHaveBeenCalled();
      if (withCoupon)
        expect(h.coupons.recordRedemption).toHaveBeenCalledWith(
          expect.objectContaining({ discountAmount: 0.5 }),
        );
    },
  );

  it('does not count explicitly waived value as an ambassador sale even if a caller passes a positive amount', async () => {
    const lookup = vi.fn();
    const service = new AmbassadorsService(
      { ambassadorProfile: { findFirst: lookup } } as never,
      {} as never,
    );
    await service.recordSale({
      type: 'ONE_TIME',
      ambassadorCode: 'AMB',
      amount: 0.5,
      metadata: { gatewayWaived: true },
    } as unknown as Payment);
    expect(lookup).not.toHaveBeenCalled();
  });
});

describe('verified course settlement references', () => {
  it('persists the verified invoice and payment before ordinary admin refund, and tolerates duplicate webhooks', async () => {
    const h = checkoutHarness(100, 20);
    await h.create();
    await h.service.handleWebhook('signed-body');
    await h.service.handleWebhook('signed-body');
    expect(h.current().metadata).toMatchObject({
      invoiceId: 'invoice-1',
      providerPaymentId: 'provider-payment-1',
      verifiedProviderPaymentId: 'provider-payment-1',
    });
    expect(h.enrollments.enrollAfterPayment).toHaveBeenCalledOnce();
    expect(h.coupons.recordRedemption).toHaveBeenCalledOnce();
    expect(h.wallet.creditMentorShare).toHaveBeenCalledOnce();
    await h.service.refundByAdmin(
      'payment-1',
      { reason: 'REQUESTED_BY_CUSTOMER' },
      'admin-1',
    );
    expect(h.provider.refund).toHaveBeenCalledWith(
      expect.objectContaining({
        providerPaymentId: 'link-1',
        providerInvoiceId: 'invoice-1',
        verifiedPaymentId: 'provider-payment-1',
        amount: 80,
      }),
    );
    expect(h.enrollments.revokeAfterRefund).toHaveBeenCalledOnce();
  });

  it('does not retain references from an amount-mismatched success', async () => {
    const h = checkoutHarness();
    await h.create();
    h.provider.verifyWebhook.mockResolvedValueOnce({
      ...(await h.provider.verifyWebhook()),
      amount: 1,
    });
    await h.service.handleWebhook('signed-body');
    expect(h.current().status).toBe('PENDING');
    expect(h.current().metadata.invoiceId).toBeUndefined();
    expect(h.current().metadata.verifiedProviderPaymentId).toBeUndefined();
    expect(h.enrollments.enrollAfterPayment).not.toHaveBeenCalled();
  });

  it('retains a payment-only verified webhook reference for an ordinary refund', async () => {
    const h = checkoutHarness();
    await h.create();
    h.provider.verifyWebhook.mockResolvedValue({
      ...(await h.provider.verifyWebhook()),
      providerInvoiceId: undefined,
    });
    await h.service.handleWebhook('signed-body');
    await h.service.refundByAdmin('payment-1', { reason: 'OTHER' }, 'admin-1');
    expect(h.provider.refund).toHaveBeenCalledWith(expect.objectContaining({
      providerPaymentId: 'link-1',
      providerInvoiceId: undefined,
      verifiedPaymentId: 'provider-payment-1',
    }));
  });

  it('does not promote an ambiguous invoice event identifier into the direct refund reference', async () => {
    const h = checkoutHarness();
    await h.create();
    h.provider.verifyWebhook.mockResolvedValue({
      ...(await h.provider.verifyWebhook()),
      providerPaymentId: 'invoice-1',
      verifiedPaymentId: undefined,
    });
    await h.service.handleWebhook('signed-body');
    expect(h.current().metadata.verifiedProviderPaymentId).toBeUndefined();
    await h.service.refundByAdmin('payment-1', { reason: 'OTHER' }, 'admin-1');
    expect(h.provider.refund).toHaveBeenCalledWith(expect.objectContaining({
      providerInvoiceId: 'invoice-1',
      verifiedPaymentId: undefined,
    }));
  });
});

describe('failed provider coupon holds', () => {
  it('releases the reservation after a definitive provider rejection', async () => {
    const h = checkoutHarness();
    h.provider.createPayment.mockRejectedValueOnce(
      new GatewayRequestRejectedError('rejected 422'),
    );
    await expect(h.create()).rejects.toThrow();
    expect(h.current().status).toBe('FAILED');
    expect(h.current().metadata.couponHoldActive).not.toBe(true);
  });

  it('retains the reservation after an uncertain network failure', async () => {
    const h = checkoutHarness();
    h.provider.createPayment.mockRejectedValueOnce(
      new Error('connection lost after request'),
    );
    await expect(h.create()).rejects.toThrow();
    expect(h.current()).toMatchObject({
      status: 'FAILED',
      metadata: { couponHoldActive: true },
    });
  });
});
