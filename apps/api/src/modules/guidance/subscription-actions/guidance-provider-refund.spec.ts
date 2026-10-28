import { describe, expect, it, vi } from 'vitest';
import type { Payment } from '@prisma/client';
import type { PrismaService } from '../../../database/prisma/prisma.service';
import type { IPaymentProvider } from '../../payments/providers/payment-provider.interface';
import { requestGuidanceProviderRefund } from './guidance-provider-refund';

function setup(metadata: Record<string, unknown> = {}) {
  let payment = { id: 'p', userId: 'student', amount: { toString: () => '100.00' }, metadata: { product: 'guidance_package', verifiedProviderPaymentId: 'pay_real', ...metadata } } as unknown as Payment;
  const paymentUpdate = vi.fn(async ({ data }) => { payment = { ...payment, ...data }; return payment; });
  const prisma = { payment: { update: paymentUpdate }, guidanceSubscriptionRequest: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) }, guidanceAudit: { create: vi.fn().mockResolvedValue({}) }, $transaction: vi.fn() };
  prisma.$transaction.mockImplementation((run) => run(prisma));
  const gateway = { refund: vi.fn().mockResolvedValue({ providerRefundId: 'pay_real' }), inspectPayment: vi.fn().mockResolvedValue({ id: 'pay_real', amountMinor: 10000n, refundedMinor: 0n }) };
  const run = () => requestGuidanceProviderRefund({ prisma: prisma as unknown as PrismaService, payment, gateway: gateway as unknown as IPaymentProvider, actorId: 'admin', params: { providerPaymentId: 'link', verifiedPaymentId: 'pay_real', amount: 100, reason: 'REQUESTED_BY_CUSTOMER' } });
  return { run, prisma, gateway, paymentUpdate, current: () => payment };
}

describe('Guidance provider refund sends once and waits for financial confirmation', () => {
  it('persists intent before calling provider and does not treat accepted HTTP as money returned', async () => {
    const h = setup();
    h.gateway.refund.mockImplementation(async () => {
      expect((h.current().metadata as Record<string, unknown>).guidanceRefundIntent).toMatchObject({ state: 'REQUESTED' });
      return { providerRefundId: 'pay_real' };
    });
    expect(await h.run()).toBe('PENDING');
    expect(h.current().status).not.toBe('REFUNDED');
    expect(h.prisma.guidanceSubscriptionRequest.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'PROCESSING' } }));
  });
  it('repeated pending attempts only inspect and never send a second refund', async () => {
    const h = setup();
    expect(await h.run()).toBe('PENDING'); expect(await h.run()).toBe('PENDING');
    expect(h.gateway.refund).toHaveBeenCalledOnce();
    expect(h.gateway.inspectPayment).toHaveBeenCalledTimes(2);
  });
  it('an ambiguous network outcome stays pending and is never blindly resent', async () => {
    const h = setup(); h.gateway.refund.mockRejectedValue(new Error('socket closed after provider accepted'));
    expect(await h.run()).toBe('PENDING'); expect(await h.run()).toBe('PENDING');
    expect(h.gateway.refund).toHaveBeenCalledOnce();
    expect((h.current().metadata as Record<string, unknown>).guidanceRefundIntent).toMatchObject({ state: 'UNKNOWN' });
  });
  it('a restart after durable REQUESTED does not repeat the external request', async () => {
    const h = setup({ guidanceRefundIntent: { state: 'REQUESTED', requestedAt: '2026-10-27T00:00:00Z' } });
    expect(await h.run()).toBe('PENDING'); expect(h.gateway.refund).not.toHaveBeenCalled();
  });
  it('confirms only a matching full cumulative refund observation', async () => {
    const h = setup(); await h.run();
    h.gateway.inspectPayment.mockResolvedValue({ id: 'pay_real', amountMinor: 10000n, refundedMinor: 10000n });
    expect(await h.run()).toBe('CONFIRMED'); expect(h.gateway.refund).toHaveBeenCalledOnce();
  });
  it.each([
    { id: 'other', amountMinor: 10000n, refundedMinor: 10000n },
    { id: 'pay_real', amountMinor: 10001n, refundedMinor: 10000n },
    { id: 'pay_real', amountMinor: 10000n, refundedMinor: 9999n },
    { id: 'pay_real', amountMinor: 10000n, refundedMinor: null },
  ])('does not confirm mismatched/partial/unknown observation %#', async state => {
    const h = setup(); h.gateway.inspectPayment.mockResolvedValue(state as never);
    expect(await h.run()).toBe('PENDING');
  });
  it('accepts an explicit full refund confirmation returned by the adapter', async () => {
    const h = setup(); h.gateway.refund.mockResolvedValue({ providerRefundId: 'pay_real', confirmed: true } as never);
    expect(await h.run()).toBe('CONFIRMED'); expect(h.gateway.inspectPayment).not.toHaveBeenCalled();
  });
});
