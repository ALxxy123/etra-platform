import { createInitialMonthlyInTx, settleRenewalInTx, lockRenewalScopeInTx } from '../billing/guidance-billing.service';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { GuidanceEnrollmentStatus } from '@etra/validators';
import type { Payment } from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { PaymentProductRegistry, type PaymentProductHandler } from '../../payments/payment-products';
import { releaseOpenSessionsInTx } from '../sessions/open-sessions';
import { GuidanceEntitlementLedger } from './entitlement-ledger.service';
import { counterGrants, LIVE_ENROLLMENT_STATUSES, PAID_LIVE_STATUSES, settlementAction } from './package-rules';

interface LinkRow {
  id: string;
  enrollmentId: string;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';
  purpose: string;
  billingPeriodId: string | null;
}

interface EnrollmentRow {
  id: string;
  userId: string;
  trackId: string;
  status: GuidanceEnrollmentStatus;
  entitlementSnapshot: unknown;
}

type GrantOutcome =
  | { kind: 'already' }
  | { kind: 'conflict'; enrollmentId: string; userId: string }
  | { kind: 'renewal-review'; enrollmentId: string; paymentId: string }
  | { kind: 'activated'; enrollmentId: string; userId: string; trackTitle: string; packageName: string; oversold: boolean };

/**
 * تسوية دفعات الإرشاد — معالج `guidance_package` في خطّ تسوية الدفع العام.
 *
 * كل دالة معاملة واحدة تبدأ بقفل صفّ الوسيط ثم صفّ الاشتراك، فالـwebhook
 * المكرّر والمتزامن ينتهي إلى منح واحد: مفاتيح الدفتر
 * `payment:<id>:grant:<key>` تكمل الحماية لو أُعيدت التسوية بعد منح جزئي.
 */
@Injectable()
export class GuidanceEnrollmentSettlement implements PaymentProductHandler, OnModuleInit {
  readonly kind = 'guidance_package';
  private readonly logger = new Logger(GuidanceEnrollmentSettlement.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: GuidanceEntitlementLedger,
    private readonly notifications: NotificationsService,
    private readonly registry: PaymentProductRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async grant(payment: Payment): Promise<void> {
    const outcome = await this.prisma.$transaction(async (tx): Promise<GrantOutcome> => {
      const link = await this.lockLink(tx, payment.id);
      if (link.status === 'PAID' || link.status === 'REFUNDED') return { kind: 'already' };
      if (link.purpose === 'RENEWAL') {
        const period = await tx.guidanceBillingPeriod.findUnique({ where: { paymentId: payment.id } });
        if (!period) throw new Error('فترة التجديد غير موجودة');
        if (period.status === 'EXPIRED' || !period.holdExpiresAt || period.holdExpiresAt <= new Date()) {
          // The financial event is real; expired checkout terms cannot be revived.
          await tx.$queryRaw`SELECT id FROM guidance_enrollments WHERE id = ${link.enrollmentId}::uuid FOR UPDATE`;
          await tx.guidanceEnrollmentPayment.update({ where: { id: link.id }, data: { status: 'PAID' } });
          await tx.guidanceBillingPeriod.update({ where: { id: period.id }, data: { status: 'EXPIRED', paidAt: new Date() } });
          const student = await tx.guidanceEnrollment.findUniqueOrThrow({ where: { id: link.enrollmentId }, select: { userId: true } });
          await tx.guidanceAudit.create({ data: { actorId: student.userId, action: 'subscription.renewal.late_payment_review', entityType: 'GuidanceBillingPeriod', entityId: period.id,
            reason: 'وصل دفع بعد انتهاء حجز التجديد؛ لا تمديد ولا منح رصيد قبل التسوية الإدارية', metadata: { paymentId: payment.id, enrollmentId: link.enrollmentId } } });
          const admins = await tx.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } });
          for (const admin of admins) await tx.notification.upsert({ where: { dedupeKey: `guidance-payment:${payment.id}:late-renewal:${admin.id}` }, update: {}, create: {
            userId: admin.id, type: 'PAYMENT', title: 'دفعة تجديد متأخرة تحتاج تسوية',
            message: 'وصل دفع تجديد بعد انتهاء الحجز. سُجّل المال ولم تمتد الخدمات أو الأرصدة؛ راجع الدفعة دون استرداد تلقائي.',
            data: { enrollmentId: link.enrollmentId, paymentId: payment.id }, dedupeKey: `guidance-payment:${payment.id}:late-renewal:${admin.id}`,
          } });
          return { kind: 'renewal-review', enrollmentId: link.enrollmentId, paymentId: payment.id };
        }
        await lockRenewalScopeInTx(tx, link.enrollmentId);
      }
      const rows = await tx.$queryRaw<EnrollmentRow[]>`
        SELECT id, "userId", "trackId", status::text AS status, "entitlementSnapshot"
        FROM guidance_enrollments WHERE id = ${link.enrollmentId}::uuid FOR UPDATE`;
      const enrollment = rows[0];
      if (link.purpose === 'RENEWAL') {
        await settleRenewalInTx(tx, this.ledger, payment.id, new Date());
        return { kind: 'already' };
      }
      if (!enrollment) throw new Error(`اشتراك الدفعة ${payment.id} غير موجود`);

      const other =
        enrollment.status === 'CANCELLED'
          ? await tx.guidanceEnrollment.findFirst({
              where: {
                userId: enrollment.userId,
                trackId: enrollment.trackId,
                id: { not: enrollment.id },
                status: { in: [...LIVE_ENROLLMENT_STATUSES] },
              },
              select: { id: true, status: true },
            })
          : null;
      const action = settlementAction(enrollment.status, other?.status ?? null);

      // المال وصل في كل الحالات — الوسيط يسجّله، والمنح بحسب الحالة.
      await tx.guidanceEnrollmentPayment.update({ where: { id: link.id }, data: { status: 'PAID' } });
      if (action === 'ALREADY') return { kind: 'already' };
      if (action === 'CONFLICT') return { kind: 'conflict', enrollmentId: enrollment.id, userId: enrollment.userId };
      if (action === 'REVIVE' && other) {
        await tx.guidanceEnrollment.update({
          where: { id: other.id },
          data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: 'superseded_by_paid' },
        });
      }

      const now = new Date();
      const activated = await tx.guidanceEnrollment.update({
        where: { id: enrollment.id },
        // «بانتظار التعيين» — لا تاريخ بدء ولا نهاية قبل تفعيل الخطة (AC-03).
        data: { status: 'PENDING_MATCH', paidAt: now, holdExpiresAt: null, cancelledAt: null, cancelReason: null },
        select: {
          track: { select: { title: true, enrollmentCapacity: true } },
          package: { select: { name: true } },
        },
      });
      await createInitialMonthlyInTx(tx, enrollment.id, payment.id, now);
      // اشترك فعلاً ⇒ خرج من قائمة انتظار المسار، فلا يحجز إشعار مقعد عن غيره.
      await tx.guidanceWaitlistEntry.updateMany({
        where: { userId: enrollment.userId, trackId: enrollment.trackId, status: { in: ['WAITING', 'NOTIFIED'] } },
        data: { status: 'CONVERTED' },
      });
      for (const grant of counterGrants(enrollment.entitlementSnapshot)) {
        await this.ledger.grantInTx(tx, {
          enrollmentId: enrollment.id,
          key: grant.key,
          quantity: grant.quantity,
          idempotencyKey: `payment:${payment.id}:grant:${grant.key}`,
          reason: 'purchase',
        });
      }

      // مهلة الحجز انقضت وامتلأ المسار قبل وصول الدفعة: يبقى الاشتراك (دفع)،
      // وينتظر التعيين، ويُنبَّه الأدمن لرفع السعة.
      const capacity = activated.track.enrollmentCapacity;
      const paidLive =
        capacity === null
          ? 0
          : await tx.guidanceEnrollment.count({
              where: { trackId: enrollment.trackId, status: { in: [...PAID_LIVE_STATUSES] } },
            });
      return {
        kind: 'activated',
        enrollmentId: enrollment.id,
        userId: enrollment.userId,
        trackTitle: activated.track.title,
        packageName: activated.package.name,
        oversold: capacity !== null && paidLive > capacity,
      };
    });

    if (outcome.kind === 'activated') {
      await this.notifications.create({
        userId: outcome.userId,
        type: 'SYSTEM',
        title: 'تأكّد اشتراكك في إرشاد إترا',
        message: `باقة ${outcome.packageName} في مسار ${outcome.trackTitle}. نعيّن لك مرشداً الآن — ولا تبدأ مدة باقتك قبل اعتماد خطتك.`,
        data: { enrollmentId: outcome.enrollmentId },
        dedupeKey: `guidance-enrollment:${outcome.enrollmentId}:paid`,
      });
      if (outcome.oversold) {
        await this.notifications.notifyAdmins({
          type: 'SYSTEM',
          title: 'مسار إرشاد تجاوز سعته',
          message: `وصلت دفعة بعد انتهاء مهلة المقعد في مسار ${outcome.trackTitle} — راجع سعة المرشدين.`,
          data: { enrollmentId: outcome.enrollmentId },
          dedupeKey: `guidance-enrollment:${outcome.enrollmentId}:oversold`,
        });
      }
    } else if (outcome.kind === 'conflict') {
      this.logger.error(`دفعة إرشاد ${payment.id} لاشتراك ملغى وللطالب اشتراك مدفوع آخر في المسار`);
      await this.notifications.notifyAdmins({
        type: 'PAYMENT',
        title: 'دفعة إرشاد مكرّرة تحتاج استرداداً',
        message: `وصلت الدفعة ${payment.id} لمحاولة اشتراك مستبدلة، وللطالب اشتراك مدفوع قائم في المسار نفسه. لم يُمنح شيء — استردّها.`,
        data: { paymentId: payment.id, enrollmentId: outcome.enrollmentId },
        dedupeKey: `guidance-payment:${payment.id}:conflict`,
      });
    }
  }

  async revoke(payment: Payment): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const link = await this.lockLink(tx, payment.id);
      if (link.status === 'REFUNDED') return;
      await tx.$queryRaw`SELECT id FROM guidance_enrollments WHERE id = ${link.enrollmentId}::uuid FOR UPDATE`;
      if (link.billingPeriodId) {
        const subscription = await tx.guidanceSubscription.findUnique({ where: { enrollmentId: link.enrollmentId } });
        await tx.guidanceBillingPeriod.update({ where: { id: link.billingPeriodId }, data: { status: 'REFUNDED' } });
        if (subscription?.currentPeriodId !== link.billingPeriodId) {
          // An older period refund must never revoke a later, independently paid term.
          await tx.guidanceEnrollmentPayment.update({ where: { id: link.id }, data: { status: 'REFUNDED' } });
          return;
        }
        await tx.guidanceSubscription.update({ where: { id: subscription.id }, data: { status: 'CANCELLED', renewalMode: 'MANUAL' } });
      }
      // الجلسات المحجوزة تُلغى أولاً ويُحرَّر رصيدها، ثم يُسحب المتاح كله.
      await releaseOpenSessionsInTx(tx, this.ledger, { enrollmentId: link.enrollmentId, reason: 'refunded' });
      const balances = await tx.guidanceEntitlementBalance.findMany({
        where: { enrollmentId: link.enrollmentId },
        select: { key: true },
      });
      for (const { key } of balances) {
        await this.ledger.revokeAvailableInTx(tx, {
          enrollmentId: link.enrollmentId,
          key,
          idempotencyKey: `payment:${payment.id}:revoke:${key}`,
          reason: 'refund',
        });
      }
      await tx.guidanceEnrollmentPayment.update({ where: { id: link.id }, data: { status: 'REFUNDED' } });
      // الاسترداد يُنهي الإرشاد: التعيين النشط لا يبقى يشغل سعة المرشد.
      await tx.guidanceMentorAssignment.updateMany({
        where: { enrollmentId: link.enrollmentId, status: 'ACTIVE' },
        data: { status: 'ENDED', endedAt: new Date(), endReason: 'أُلغي الاشتراك بالاسترداد' },
      });
      await tx.guidanceEnrollment.updateMany({
        where: { id: link.enrollmentId, status: { not: 'CANCELLED' } },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: 'refunded' },
      });
    });
  }

  /** فشل الدفع: يُحرَّر المقعد فوراً بدل انتظار انقضاء المهلة. */
  async failed(payment: Payment): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const link = await this.lockLink(tx, payment.id);
      if (link.status !== 'PENDING') return;
      if (link.purpose === 'RENEWAL') await tx.guidanceBillingPeriod.updateMany({ where: { paymentId: payment.id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
      await tx.guidanceEnrollmentPayment.update({ where: { id: link.id }, data: { status: 'FAILED' } });
      await tx.guidanceEnrollment.updateMany({
        where: { id: link.enrollmentId, status: 'PENDING_PAYMENT' },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: 'payment_failed' },
      });
    });
  }

  private async lockLink(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    paymentId: string,
  ): Promise<LinkRow> {
    const rows = await tx.$queryRaw<LinkRow[]>`
      SELECT id, "enrollmentId", "billingPeriodId", purpose::text AS purpose, status::text AS status FROM guidance_enrollment_payments
      WHERE "paymentId" = ${paymentId}::uuid FOR UPDATE`;
    const link = rows[0];
    // الرمي يُبقي الدفعة «معلّقة التسوية» فتُعاد المحاولة ويُنبَّه الأدمن.
    if (!link) throw new Error(`لا اشتراك إرشاد مربوط بالدفعة ${paymentId}`);
    return link;
  }
}
