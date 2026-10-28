import { ConflictException } from '@nestjs/common';
import type { Payment } from '@prisma/client';
import type { PrismaService } from '../../../database/prisma/prisma.service';
import { paymentProductKind } from '../../payments/payment-products';

/** A guidance policy approval pauses services under the same enrollment lock used
 * by session outcomes. Finance still uses the real gateway and existing settlement.
 * No override in the generic finance UI may bypass the guidance product policy. */
export async function assertGuidanceRefundAuthorization(prisma: PrismaService, payment: Pick<Payment, 'metadata' | 'id'>) {
  if (paymentProductKind(payment) !== 'guidance_package') return null;
  const link = await prisma.guidanceEnrollmentPayment.findUnique({ where: { paymentId: payment.id }, include: { enrollment: { select: { status: true } } } });
  if (!link || link.purpose !== 'PURCHASE' || link.status !== 'PAID' || link.enrollment.status !== 'PAUSED') {
    throw new ConflictException('يلزم طلب استرداد أولي معتمد من إدارة الإرشاد وتعليق الخدمات قبل استرداد الدفعة');
  }
  const approved = await prisma.guidanceSubscriptionRequest.findFirst({ where: { enrollmentId: link.enrollmentId, paymentId: payment.id, kind: 'REFUND', status: { in: ['APPROVED', 'PROCESSING'] } } });
  if (!approved) throw new ConflictException('لم يُعتمد طلب استرداد الإرشاد لهذه الدفعة');
  const [used, renewal] = await Promise.all([
    prisma.guidanceSession.count({ where: { enrollmentId: link.enrollmentId, status: 'COMPLETED' } }),
    prisma.guidanceEnrollmentPayment.count({ where: { enrollmentId: link.enrollmentId, purpose: { not: 'PURCHASE' }, status: 'PAID' } }),
  ]);
  if (used > 0 || renewal > 0) throw new ConflictException('تغيّرت أهلية استرداد الإرشاد وتحتاج مراجعة الإدارة');
  return { daysSincePayment: null, outsideWindow: false, bootcampStarted: false };
}
