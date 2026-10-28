import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { Prisma, type GuidanceSubscriptionRequest } from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { lockEnrollment } from '../journey/journey.prisma.repository';
import { GuidanceEntitlementLedger } from '../packages/entitlement-ledger.service';
import { releaseOpenSessionsInTx } from '../sessions/open-sessions';
import { initialGuidanceRefundEligibility, remainingFreezeMilliseconds, resumedFreezeEnd } from './subscription-action-rules';

type Tx = Prisma.TransactionClient;
const summary = (request: GuidanceSubscriptionRequest) => ({
  ...request,
  remainingMilliseconds: request.remainingMilliseconds === null ? null : Number(request.remainingMilliseconds),
  // Approval only authorizes a subsequent finance operation. It never confirms a refund.
  providerRefundConfirmed: false,
});

@Injectable()
export class GuidanceSubscriptionActionsService {
  constructor(private readonly prisma: PrismaService, private readonly ledger: GuidanceEntitlementLedger) {}

  async mine(userId: string, enrollmentId: string) {
    const enrollment = await this.prisma.guidanceEnrollment.findFirst({ where: { id: enrollmentId, userId }, select: { id: true } });
    if (!enrollment) throw new NotFoundException();
    return this.requests({ enrollmentId, userId });
  }

  async listAdmin() {
    const requests = await this.requests({});
    const ids = [...new Set(requests.map((r) => r.enrollmentId))];
    const enrollments = await this.prisma.guidanceEnrollment.findMany({
      where: { id: { in: ids } },
      select: { id: true, status: true, user: { select: { id: true, fullName: true, email: true } }, track: { select: { title: true } } },
    });
    return requests.map((r) => ({ ...r, enrollment: enrollments.find((e) => e.id === r.enrollmentId) }));
  }

  private async requests(where: Prisma.GuidanceSubscriptionRequestWhereInput) {
    const requests = await this.prisma.guidanceSubscriptionRequest.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200 });
    const paymentIds = requests.flatMap((r) => r.paymentId ? [r.paymentId] : []);
    const payments = await this.prisma.payment.findMany({ where: { id: { in: paymentIds } }, select: { id: true, status: true, refundedAt: true } });
    return requests.map((r) => {
      const payment = payments.find((p) => p.id === r.paymentId);
      return { ...summary(r), paymentStatus: payment?.status ?? null, providerRefundConfirmed: payment?.status === 'REFUNDED', refundedAt: payment?.refundedAt ?? null };
    });
  }

  async request(userId: string, enrollmentId: string, input: { kind: 'FREEZE' | 'REFUND'; reason: string; requestKey: string }, now = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      const enrollment = await lockEnrollment(tx, enrollmentId);
      if (!enrollment || enrollment.userId !== userId) throw new NotFoundException();
      const replay = await tx.guidanceSubscriptionRequest.findUnique({ where: { requestKey: input.requestKey } });
      if (replay) {
        if (replay.userId !== userId || replay.enrollmentId !== enrollmentId || replay.kind !== input.kind || replay.reason !== input.reason) throw new ConflictException('مفتاح الطلب مستخدم لطلب مختلف');
        return summary(replay);
      }
      const open = await tx.guidanceSubscriptionRequest.findFirst({ where: { enrollmentId, status: { in: ['PENDING', 'APPROVED', 'PROCESSING'] } } });
      if (open) throw new ConflictException('يوجد طلب مفتوح لهذا الاشتراك');
      if (!['PENDING_MATCH', 'DIAGNOSIS', 'ACTIVE'].includes(enrollment.status)) throw new ConflictException('الاشتراك غير متاح لهذا الإجراء');
      const detail = await tx.guidanceEnrollment.findUniqueOrThrow({ where: { id: enrollmentId }, select: { accessOrigin: true, endsAt: true, startsAt: true } });
      if (detail.accessOrigin !== 'PURCHASE') throw new ConflictException('تُدار المنحة التجريبية من شاشة المنح ولا تُجمّد أو تُسترد مالياً');
      if (detail.endsAt && detail.endsAt <= now) throw new ConflictException('انتهت الفترة؛ التجديد هو وسيلة التمديد المدفوعة');
      let paymentId: string | null = null;
      if (input.kind === 'REFUND') paymentId = await this.assertRefundInTx(tx, enrollmentId, now);
      const request = await tx.guidanceSubscriptionRequest.create({ data: { enrollmentId, userId, kind: input.kind, reason: input.reason, requestKey: input.requestKey, paymentId } });
      await this.audit(tx, userId, request.id, 'request', input.reason, { kind: input.kind, enrollmentId });
      return summary(request);
    }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('مفتاح الطلب مستخدم بالفعل؛ حدّث الطلبات قبل إعادة المحاولة');
      throw error;
    });
  }

  async decide(actorId: string, id: string, input: { decision: 'APPROVE' | 'REJECT'; reason: string }, now = new Date()) {
    const candidate = await this.prisma.guidanceSubscriptionRequest.findUnique({ where: { id } });
    if (!candidate) throw new NotFoundException();
    return this.prisma.$transaction(async (tx) => {
      const enrollment = await lockEnrollment(tx, candidate.enrollmentId);
      if (!enrollment) throw new NotFoundException();
      const request = await tx.guidanceSubscriptionRequest.findUniqueOrThrow({ where: { id } });
      const nextStatus = input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      if (request.status === nextStatus) return summary(request);
      if (request.status !== 'PENDING') throw new ConflictException('اتُّخذ قرار في هذا الطلب بالفعل');
      let remainingMilliseconds: bigint | null = null;
      if (input.decision === 'APPROVE') {
        if (!['PENDING_MATCH', 'DIAGNOSIS', 'ACTIVE'].includes(enrollment.status)) throw new ConflictException('حالة الاشتراك لا تسمح بالموافقة');
        const detail = await tx.guidanceEnrollment.findUniqueOrThrow({ where: { id: enrollment.id }, select: { endsAt: true, accessOrigin: true } });
        if (detail.accessOrigin !== 'PURCHASE') throw new ConflictException('المنحة ليست اشتراكاً مدفوعاً');
        if (request.kind === 'REFUND') await this.assertRefundInTx(tx, enrollment.id, request.createdAt, request.paymentId);
        remainingMilliseconds = remainingFreezeMilliseconds(detail.endsAt, now);
        if (request.kind === 'FREEZE' && remainingMilliseconds === 0n) throw new ConflictException('انتهت مدة الاشتراك قبل الموافقة');
        // Enrollment row is locked before sessions and balances, as in the refund/session outcome path.
        await tx.guidanceEnrollment.update({ where: { id: enrollment.id }, data: { status: 'PAUSED' } });
        await tx.guidanceSubscription.updateMany({ where: { enrollmentId: enrollment.id }, data: { status: 'FROZEN', renewalMode: 'MANUAL' } });
        await releaseOpenSessionsInTx(tx, this.ledger, { enrollmentId: enrollment.id, reason: request.kind === 'FREEZE' ? 'تجميد وافقت عليه الإدارة' : 'تعليق الخدمة بعد اعتماد طلب الاسترداد — لم يُعد المال بعد', actorId });
      }
      const updated = await tx.guidanceSubscriptionRequest.update({ where: { id }, data: {
        status: nextStatus, decisionReason: input.reason, decidedById: actorId, decidedAt: now,
        ...(input.decision === 'APPROVE' ? { frozenAt: now, remainingMilliseconds, previousEnrollmentStatus: enrollment.status } : {}),
      } });
      await this.audit(tx, actorId, id, `decision.${nextStatus.toLowerCase()}`, input.reason, { kind: request.kind, enrollmentId: enrollment.id, providerRefundConfirmed: false });
      return summary(updated);
    });
  }

  async resume(actorId: string, id: string, reason: string, now = new Date()) {
    const candidate = await this.prisma.guidanceSubscriptionRequest.findUnique({ where: { id } });
    if (!candidate) throw new NotFoundException();
    return this.prisma.$transaction(async (tx) => {
      const enrollment = await lockEnrollment(tx, candidate.enrollmentId);
      if (!enrollment) throw new NotFoundException();
      const request = await tx.guidanceSubscriptionRequest.findUniqueOrThrow({ where: { id } });
      if (request.kind !== 'FREEZE') throw new ConflictException('طلب الاسترداد لا يُستأنف بوصفه تجميداً');
      if (request.status === 'RESUMED') return summary(request);
      if (request.status !== 'APPROVED' || !request.frozenAt || enrollment.status !== 'PAUSED') throw new ConflictException('لا يوجد تجميد معتمد قابل للاستئناف');
      const status = request.previousEnrollmentStatus;
      if (status !== 'PENDING_MATCH' && status !== 'DIAGNOSIS' && status !== 'ACTIVE') throw new ConflictException('حالة ما قبل التجميد غير صالحة');
      const endsAt = resumedFreezeEnd(request.remainingMilliseconds, now);
      const graceEndsAt = endsAt ? new Date(endsAt.getTime() + 3 * 86_400_000) : null;
      await tx.guidanceEnrollment.update({ where: { id: enrollment.id }, data: { status, endsAt } });
      const subscription = await tx.guidanceSubscription.findUnique({ where: { enrollmentId: enrollment.id } });
      if (subscription) {
        await tx.guidanceSubscription.update({ where: { id: subscription.id }, data: { status: 'ACTIVE', endsAt, graceEndsAt, renewalMode: 'MANUAL' } });
        if (subscription.currentPeriodId) await tx.guidanceBillingPeriod.updateMany({ where: { id: subscription.currentPeriodId, subscriptionId: subscription.id, status: 'ACTIVE' }, data: { endsAt } });
      }
      const updated = await tx.guidanceSubscriptionRequest.update({ where: { id }, data: { status: 'RESUMED', resumedAt: now } });
      await this.audit(tx, actorId, id, 'resume', reason, { enrollmentId: enrollment.id, endsAt: endsAt?.toISOString() ?? null });
      return summary(updated);
    });
  }

  private async assertRefundInTx(tx: Tx, enrollmentId: string, requestedAt: Date, expectedPaymentId?: string | null) {
    const detail = await tx.guidanceEnrollment.findUniqueOrThrow({ where: { id: enrollmentId }, select: { accessOrigin: true, startsAt: true } });
    const payments = await tx.guidanceEnrollmentPayment.findMany({ where: { enrollmentId, status: 'PAID' }, orderBy: { createdAt: 'asc' }, include: { payment: { select: { id: true, status: true, paidAt: true } } } });
    // An initial term cannot be refunded as though subsequent monthly renewals did not exist.
    if (payments.some((p) => p.purpose !== 'PURCHASE')) throw new UnprocessableEntityException('استرداد اشتراك جُدّد يتطلب سياسة تجديدات معتمدة؛ لم تُفعّل بعد');
    const purchase = payments.find((p) => p.purpose === 'PURCHASE' && p.payment.status === 'PAID');
    if (!purchase || (expectedPaymentId && purchase.paymentId !== expectedPaymentId)) throw new ConflictException('لا توجد دفعة أولية مؤكدة مطابقة');
    // COMPLETED is actual use. STUDENT_NO_SHOW/LATE_CANCELLED reflect separately configured
    // attendance policy; they are not silently treated as an attended paid session.
    const usedPaidSessions = await tx.guidanceSession.count({ where: { enrollmentId, status: 'COMPLETED' } });
    const eligible = initialGuidanceRefundEligibility({ purpose: purchase.purpose, paidAt: purchase.payment.paidAt, serviceStartsAt: detail.startsAt, usedPaidSessions, accessOrigin: detail.accessOrigin, requestedAt });
    if (!eligible.eligible) throw new UnprocessableEntityException(eligible.reason);
    return purchase.paymentId;
  }

  private audit(tx: Tx, actorId: string, entityId: string, action: string, reason: string, metadata: Prisma.InputJsonValue) {
    return tx.guidanceAudit.create({ data: { actorId, entityType: 'subscription_request', entityId, action: `subscription.${action}`, reason, metadata } });
  }
}
