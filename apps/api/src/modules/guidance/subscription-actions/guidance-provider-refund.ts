import type { Payment, Prisma } from '@prisma/client';
import type { PrismaService } from '../../../database/prisma/prisma.service';
import type { IPaymentProvider, RefundParams } from '../../payments/providers/payment-provider.interface';
import { decimalSarToMinor } from '../../payments/wallet-funding';

type Intent = { state?: string; providerPaymentId?: string; requestedAt?: string };

/** Must run under the existing payment lock. One durable send intent, then only
 * provider observations/webhooks after an ambiguous result. Never a second charge/refund. */
export async function requestGuidanceProviderRefund(input: {
  prisma: PrismaService;
  payment: Payment;
  gateway: IPaymentProvider;
  params: RefundParams;
  actorId: string;
}): Promise<'CONFIRMED' | 'PENDING'> {
  const { prisma, payment, gateway, params, actorId } = input;
  const metadata = (payment.metadata ?? {}) as Record<string, Prisma.InputJsonValue>;
  const prior = metadata.guidanceRefundIntent as Intent | undefined;
  if (prior?.state === 'CONFIRMED') return 'CONFIRMED';
  const now = new Date().toISOString();
  let intent = prior;
  let confirmed = false;
  if (!intent) {
    intent = { state: 'REQUESTED', requestedAt: now };
    await prisma.$transaction(async tx => {
      await tx.payment.update({ where: { id: payment.id }, data: { metadata: { ...metadata,
        guidanceRefundIntent: { ...intent, actorId, reason: params.reason }, gatewayRefundSyncNeededAt: now } } });
      await tx.guidanceSubscriptionRequest.updateMany({ where: { paymentId: payment.id, kind: 'REFUND', status: 'APPROVED' }, data: { status: 'PROCESSING' } });
      await tx.guidanceAudit.create({ data: { actorId, action: 'subscription.refund.send', entityType: 'payment', entityId: payment.id,
        reason: params.reason, metadata: { providerRefundConfirmed: false } } });
    });
    // Failure may occur after the provider accepted the request. Keep the durable
    // intent and observe the provider; never infer failure allows another send.
    try {
      const result = await gateway.refund(params);
      intent = { ...intent, state: 'SENT', ...(result.providerRefundId ? { providerPaymentId: result.providerRefundId } : {}) };
      confirmed = result.confirmed === true;
    } catch {
      intent = { ...intent, state: 'UNKNOWN' };
    }
  }
  const providerPaymentId = typeof metadata.verifiedProviderPaymentId === 'string' ? metadata.verifiedProviderPaymentId : intent.providerPaymentId;
  if (!confirmed && gateway.inspectPayment && providerPaymentId) {
    try {
      const state = await gateway.inspectPayment(providerPaymentId);
      const amount = decimalSarToMinor(payment.amount.toString());
      confirmed = state.id === providerPaymentId && state.amountMinor === amount && state.refundedMinor !== null && state.refundedMinor >= amount;
    } catch { /* Kept for the existing durable reconciliation job / verified webhook. */ }
  }
  await prisma.payment.update({ where: { id: payment.id }, data: { metadata: { ...metadata,
    guidanceRefundIntent: { ...intent, state: confirmed ? 'CONFIRMED' : intent.state ?? 'UNKNOWN', actorId, reason: params.reason,
      ...(providerPaymentId ? { providerPaymentId } : {}), ...(confirmed ? { confirmedAt: now } : {}) },
    gatewayRefundSyncNeededAt: now,
  } } });
  return confirmed ? 'CONFIRMED' : 'PENDING';
}
