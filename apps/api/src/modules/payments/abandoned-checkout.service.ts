import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { Prisma, type Payment } from '@prisma/client';
import { createHmac } from 'node:crypto';
import { PrismaService } from '../../database/prisma/prisma.service';
import { CouponsService } from '../coupons/coupons.service';
import { BootcampsService } from '../courses/bootcamps.service';
import { isActiveEnrollment } from '../enrollments/enrollment-active';
import { hasAccessExpired } from '../enrollments/enrollment-access-policy';
import { LifecycleService } from '../lifecycle/lifecycle.service';
import { MailService } from '../mail/mail.service';
import { abandonedCheckoutEmail } from '../mail/mail.templates';
import { MessagingService, toInternational } from '../notifications/messaging.service';
import { NotificationsService } from '../notifications/notifications.service';
import { checkoutNeedsReview, REUSE_MIN_REMAINING_MS } from './checkout-sessions.service';
import { PaymentLockService } from './payment-lock.service';
import { paymentProductKind } from './payment-products';
import { PaymentsService } from './payments.service';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const BATCH_SIZE = 25;
const EMAIL = 'abandonedReminderAt';
const WHATSAPP = 'checkoutWhatsAppReminderAt';
type Reminder = typeof EMAIL | typeof WHATSAPP;

const recipient = {
  user: { select: { email: true, fullName: true, phone: true } },
  course: { select: { title: true } },
} satisfies Prisma.PaymentInclude;

@Injectable()
export class AbandonedCheckoutService {
  private readonly logger = new Logger(AbandonedCheckoutService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly messaging: MessagingService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
    private readonly lock: PaymentLockService,
    private readonly lifecycle: LifecycleService,
    private readonly bootcamps: BootcampsService,
    private readonly payments: PaymentsService,
    private readonly coupons: CouponsService,
  ) {}

  private whatsappTemplate() {
    return this.messaging.isEnabled ? this.config.get<string>('WHATSAPP_TEMPLATE_CHECKOUT_FOLLOWUP')?.trim() : undefined;
  }

  private async phoneFor(userId: string) {
    if (!this.whatsappTemplate()) return null;
    const [user, preferences] = await Promise.all([
      this.prisma.user.findFirst({ where: { id: userId, deletedAt: null, status: 'ACTIVE' }, select: { phone: true } }),
      this.lifecycle.preferences(userId),
    ]);
    return preferences.reminders ? toInternational(user?.phone ?? '') : null;
  }

  async whatsappOption(userId: string) {
    const phone = await this.phoneFor(userId);
    return phone ? { phoneLastFour: phone.slice(-4), consentKey: this.phoneFingerprint(userId, phone) } : null;
  }

  async recordWhatsAppConsent(userId: string, paymentId: string, consentKey: string) {
    try {
      const phone = await this.phoneFor(userId);
      if (!phone || consentKey !== this.phoneFingerprint(userId, phone)) return;
      await this.prisma.$executeRaw`
        UPDATE payments SET metadata = (CASE WHEN jsonb_typeof(metadata) = 'object' THEN metadata ELSE '{}'::jsonb END) ||
          jsonb_build_object('checkoutWhatsAppConsent', ${consentKey}::text,
            'checkoutWhatsAppConsentAt', ${new Date().toISOString()}::text)
        WHERE id = ${paymentId}::uuid AND "userId" = ${userId}::uuid AND status = 'PENDING'
          AND "checkoutUrl" IS NOT NULL AND "checkoutExpiresAt" IS NOT NULL`;
    } catch (error) {
      this.logger.warn(`Checkout WhatsApp consent ${paymentId}: ${String(error)}`);
    }
  }

  @Cron('11 */5 * * * *', { name: 'abandoned-checkout-reminders' })
  async remindAll(): Promise<number> {
    const result = await this.lock.runSingleton('abandoned-checkout-reminders', async () => {
      const template = this.whatsappTemplate();
      const stages: Reminder[] = template ? [EMAIL, WHATSAPP] : [EMAIL];
      let sent = 0;
      for (const stage of stages) {
        for (const { id } of await this.candidates(stage, new Date())) {
          try {
            const claim = await this.lock.run(id, () => this.claim(id, stage));
            if (!claim?.payment.course) continue;
            const { payment, phone } = claim;
            const description = claim.payment.course.title;
            const resumeUrl = this.resumeUrl(id);
            if (stage === WHATSAPP) {
              if (phone && template && await this.messaging.sendToUser(payment.userId, {
                templateKey: template, text: '', variables: [description, resumeUrl],
              }, phone)) sent += 1;
              continue;
            }
            if (await this.mail.send(abandonedCheckoutEmail({
              to: payment.user.email, fullName: payment.user.fullName, description, resumeUrl,
              unsubscribeUrl: this.lifecycle.unsubscribeUrl(payment.userId, 'reminders'),
            }))) sent += 1;
            await this.notifications.create({
              userId: payment.userId, type: 'PAYMENT', title: 'عمليتك لم تكتمل',
              message: `يمكنك مراجعة عملية شراء «${description}» من صفحة الدفع.`,
              data: { paymentId: id, url: `/payment/resume?paymentId=${id}` },
              dedupeKey: `payment:${id}:checkout-reminder`,
            });
          } catch (error) {
            this.logger.warn(`Checkout reminder ${id}: ${String(error)}`);
          }
        }
      }
      return sent;
    });
    if (result.skipped) return 0;
    if (result.result) this.logger.log(`أُرسل ${result.result} من تذكيرات الدفع`);
    return result.result;
  }

  private candidates(stage: Reminder, now: Date, paymentId?: string) {
    const email = stage === EMAIL;
    const oldest = new Date(now.getTime() - (email ? DAY : 2 * DAY));
    const newest = new Date(now.getTime() - (email ? HOUR : DAY));
    return this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT p.id FROM payments p
      JOIN users u ON u.id = p."userId"
      JOIN courses c ON c.id = p."courseId"
      LEFT JOIN lifecycle_preferences prefs ON prefs."userId" = u.id
      WHERE p.type = 'ONE_TIME' AND p.status IN ('PENDING', 'FAILED')
        AND p."createdAt" > ${oldest} AND p."createdAt" <= ${newest}
        AND p."moyasarPaymentId" IS NOT NULL AND p."checkoutUrl" IS NOT NULL AND p."checkoutExpiresAt" IS NOT NULL
        AND (p."checkoutKey" IS NOT NULL OR p."checkoutClosedAt" IS NOT NULL)
        AND p."checkoutSupersededAt" IS NULL AND p."linkDeactivationError" IS NULL AND NOT p."settlementPending"
        AND p.metadata->>'product' IS NULL AND p.metadata->>'verifiedProviderPaymentId' IS NULL
        AND p.metadata->>'walletSettlementReviewAt' IS NULL AND p.metadata->>(${stage}::text) IS NULL
        AND p.metadata->>(${`${stage}Skipped`}::text) IS NULL
        AND u.status = 'ACTIVE' AND u."deletedAt" IS NULL AND COALESCE(prefs.reminders, true)
        AND c.kind = 'BOOTCAMP' AND c.status = 'PUBLISHED' AND c."deletedAt" IS NULL AND NOT c."isFree" AND NOT c."comingSoon"
        AND (c."enrollmentClosesAt" IS NULL OR c."enrollmentClosesAt" > ${now})
        AND NOT EXISTS (SELECT 1 FROM enrollments e WHERE e."studentId" = u.id AND e."courseId" = c.id
          AND e."deletedAt" IS NULL AND e.status IN ('ACTIVE', 'COMPLETED'))
        AND NOT EXISTS (SELECT 1 FROM payments newer WHERE newer."userId" = u.id AND newer."courseId" = c.id
          AND newer.type = 'ONE_TIME' AND (newer.status = 'PAID' OR
            (newer.status IN ('PENDING', 'FAILED', 'REFUNDED') AND (newer."createdAt", newer.id) > (p."createdAt", p.id))))
        ${email ? Prisma.empty : Prisma.sql`AND u.phone IS NOT NULL AND p.metadata->>'checkoutWhatsAppConsent' IS NOT NULL AND p.metadata->>(${EMAIL}::text) IS NOT NULL`}
        ${paymentId ? Prisma.sql`AND p.id = ${paymentId}::uuid` : Prisma.empty}
      ORDER BY p."createdAt", p.id LIMIT ${paymentId ? 1 : BATCH_SIZE}`);
  }

  /** Persist the attempt before sending. A lost provider response cannot cause a duplicate. */
  private async claim(id: string, stage: Reminder) {
    if (!(await this.candidates(stage, new Date(), id)).length) return null;
    const payment = await this.prisma.payment.findUniqueOrThrow({ where: { id }, include: recipient });
    const phone = stage === WHATSAPP ? toInternational(payment.user.phone ?? '') : null;
    const consent = (payment.metadata as Record<string, unknown> | null)?.checkoutWhatsAppConsent;
    const canSend = (stage === EMAIL || (!!phone && consent === this.phoneFingerprint(payment.userId, phone))) &&
      !!payment.courseId && await this.available(payment.courseId) && await this.coupons.canResumePersonalDiscount(payment);
    const key = canSend ? stage : `${stage}Skipped`;
    const claimed = await this.prisma.$executeRaw`
      UPDATE payments SET metadata = (CASE WHEN jsonb_typeof(metadata) = 'object' THEN metadata ELSE '{}'::jsonb END) ||
        jsonb_build_object(${key}::text, ${new Date().toISOString()}::text)
      WHERE id = ${id}::uuid AND status IN ('PENDING', 'FAILED') AND NOT "settlementPending" AND metadata->>(${stage}::text) IS NULL`;
    return claimed && canSend ? { payment, phone } : null;
  }

  async resume(userId: string, id: string, refresh = false) {
    const entry = await this.prisma.payment.findFirst({ where: { id, userId, type: 'ONE_TIME' }, include: {
      course: { select: { id: true, title: true, slug: true, kind: true, status: true, deletedAt: true, isFree: true } },
    } });
    const course = entry?.course;
    if (!entry || !course || course.kind !== 'BOOTCAMP' || paymentProductKind(entry)) throw new NotFoundException('عملية الدفع غير موجودة');
    let payment: Payment = entry;
    const details = { title: course.title, coursePath: `/bootcamps/${encodeURIComponent(course.slug)}` };
    if (payment.status === 'PAID' || payment.status === 'REFUNDED') {
      return { ...details, state: 'finished' as const, resultPath: `/payment/callback?paymentId=${id}` };
    }
    const [enrollment, paid] = await Promise.all([
      this.prisma.enrollment.findUnique({ where: { studentId_courseId: { studentId: userId, courseId: course.id } } }),
      this.prisma.payment.findFirst({ where: { userId, courseId: course.id, type: 'ONE_TIME', status: 'PAID' }, select: { id: true } }),
    ]);
    if (paid) return { ...details, state: 'finished' as const, resultPath: `/payment/callback?paymentId=${paid.id}` };
    if (isActiveEnrollment(enrollment)) return { ...details, state: 'finished' as const, resultPath: `/student/bootcamps/${course.id}` };
    if (course.status !== 'PUBLISHED' || course.deletedAt || hasAccessExpired(enrollment) || !await this.available(course.id)) {
      return { ...details, state: 'unavailable' as const };
    }
    let paymentUrl: string | null = null;
    if (!course.isFree && !payment.checkoutClosedAt && payment.provider === 'STREAMPAY') {
      ({ payment, paymentUrl } = await this.payments.recoverStreamPayCheckout(payment, refresh));
    } else if (!course.isFree) {
      if (refresh && !payment.checkoutClosedAt) {
        await this.payments.syncMine(userId, id);
        payment = await this.prisma.payment.findUniqueOrThrow({ where: { id } });
      }
      if (!checkoutNeedsReview(payment)) paymentUrl = this.payableUrl(payment);
    }
    if (payment.status === 'PAID' || payment.status === 'REFUNDED') {
      return { ...details, state: 'finished' as const, resultPath: `/payment/callback?paymentId=${id}` };
    }
    if (paymentUrl) {
      if (!await this.coupons.canResumePersonalDiscount(payment)) return { ...details, state: 'unavailable' as const };
      return { ...details, state: 'payable' as const, paymentUrl };
    }
    const stillOpen = !course.isFree && !payment.checkoutClosedAt &&
      (payment.status === 'PENDING' || payment.status === 'FAILED');
    if (checkoutNeedsReview(payment) || stillOpen) {
      return { ...details, state: 'review' as const, resultPath: `/payment/callback?paymentId=${id}` };
    }
    return { ...details, state: 'restart' as const };
  }

  private payableUrl(payment: Payment) {
    if (payment.status !== 'PENDING' && payment.status !== 'FAILED') return null;
    if (!payment.checkoutKey || !payment.moyasarPaymentId || payment.checkoutClosedAt || payment.checkoutSupersededAt || payment.linkDeactivatedAt) return null;
    if (!payment.checkoutExpiresAt || payment.checkoutExpiresAt.getTime() - Date.now() < REUSE_MIN_REMAINING_MS) return null;
    return payment.checkoutUrl?.startsWith('https://') ? payment.checkoutUrl : null;
  }

  private async available(courseId: string) {
    try {
      await this.bootcamps.ensurePurchasable(courseId);
      return true;
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof NotFoundException) return false;
      throw error;
    }
  }

  private phoneFingerprint(userId: string, phone: string) {
    return createHmac('sha256', this.config.getOrThrow<string>('JWT_ACCESS_SECRET'))
      .update(`checkout-whatsapp:${userId}:${phone}`).digest('hex');
  }

  private resumeUrl(paymentId: string) {
    const origin = (this.config.get<string>('WEB_ORIGIN') ?? 'https://etra.sa').split(',')[0]!.trim();
    return new URL(`/payment/resume?paymentId=${paymentId}`, origin).href;
  }
}
