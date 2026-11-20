import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, type Payment } from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma/prisma.service';
import { AccessGrantsService } from '../access-grants/access-grants.service';
import { assertScheduleFitsAccess, enrollmentAccessWindow, hasAccessExpired } from '../enrollments/enrollment-access-policy';
import { isActiveEnrollment } from '../enrollments/enrollment-active';
import { lockCourseAccess } from '../enrollments/course-access-lock';
import { MailService } from '../mail/mail.service';
import { PricingService } from '../settings/pricing.service';
import { assertBootcampCapacity, lockBootcampCapacity } from './bootcamp-seat-capacity';
import { CheckoutSessionsService } from './checkout-sessions.service';
import { PaymentLockService } from './payment-lock.service';
import { PaymentProductRegistry, type PaymentProductHandler } from './payment-products';
import { PaymentsService } from './payments.service';
import { PAYMENT_PROVIDER, type IPaymentProvider } from './providers/payment-provider.interface';
import { decimalSarToMinor, mentorShareOnCash, minorToDecimalSar } from './wallet-funding';
import { isGiftViaInvite } from './bootcamp-seat-gifts';

const DAY_MS = 86_400_000;
const PURCHASED = 'bootcamp_seats';
const inviteSelect = { id: true, email: true, createdAt: true, expiresAt: true, claimedAt: true, revokedAt: true } as const;
const orderInclude = { payment: true, invites: { select: inviteSelect, orderBy: { createdAt: 'desc' as const }, take: 100 } };
type Order = Prisma.BootcampSeatOrderGetPayload<{ include: typeof orderInclude }>;
type OrderInput = { courseId: string; quantity: number; organization?: string; expectedTotalMinor: string; requestId: string; gift?: { email: string; message?: string }; giftViaInvite?: true };
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const waitingPayment = { status: { in: ['PENDING', 'FAILED'] as ('PENDING' | 'FAILED')[] }, checkoutClosedAt: null };

function refundReview(payment: Payment) {
  const metadata = payment.metadata as Record<string, unknown> | null;
  return Boolean(metadata?.walletRefundIntent || metadata?.gatewayPartialRefundAt || metadata?.gatewayRefundSyncNeededAt);
}

function orderState(order: Order, now: Date) {
  const p = order.payment;
  if (p.status === 'REFUNDED') return 'REFUNDED';
  if (refundReview(p)) return 'REVIEW';
  if (p.status === 'PAID') return order.readyAt ? 'READY' : p.checkoutClosedAt ? 'REVIEW' : 'CONFIRMING';
  if (p.checkoutClosedAt) return 'CLOSED';
  if (p.linkDeactivationError || (!p.checkoutUrl && p.status === 'FAILED')) return 'REVIEW';
  if (p.checkoutExpiresAt && p.checkoutExpiresAt <= now) return 'CONFIRMING';
  return 'PAYMENT';
}

@Injectable()
export class BootcampSeatOrdersService implements OnModuleInit, PaymentProductHandler {
  readonly kind = PURCHASED;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly payments: PaymentsService,
    private readonly locks: PaymentLockService,
    private readonly checkouts: CheckoutSessionsService,
    private readonly products: PaymentProductRegistry,
    private readonly grants: AccessGrantsService,
    private readonly pricing: PricingService,
    private readonly mail: MailService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: IPaymentProvider,
  ) {}

  onModuleInit() {
    this.products.register(this);
  }

  async availability() {
    if (this.config.get('BOOTCAMP_SEAT_ORDERS_ENABLED') !== 'true' || this.provider.name !== 'STREAMPAY' ||
      this.config.get('SCHEDULER_ENABLED') === 'false') return { enabled: false, directGift: false };
    const policy = await this.checkouts.policy();
    const enabled = policy.sendLinkExpiry && policy.mode === 'live';
    return { enabled, directGift: enabled && this.mail.isConfigured };
  }

  private async sellableCourse(db: Prisma.TransactionClient, courseId: string, now: Date) {
    const course = await db.course.findFirst({
      where: { id: courseId, status: 'PUBLISHED', kind: 'BOOTCAMP', deletedAt: null, isFree: false, price: { gt: 0 } },
    });
    if (!course) throw new NotFoundException('المعسكر غير متاح لشراء المقاعد.');
    if (course.enrollmentClosesAt && course.enrollmentClosesAt <= now) throw new ConflictException('أُغلق التسجيل في هذا المعسكر.');
    if (course.deliveryMode === 'LIVE' && course.endsAt && course.endsAt <= now) {
      throw new ConflictException('انتهى المعسكر المباشر.');
    }
    assertScheduleFitsAccess(course, now);
    return course;
  }

  private amounts(price: Prisma.Decimal, quantity: number) {
    const unitMinor = decimalSarToMinor(price.toString());
    const totalMinor = unitMinor * BigInt(quantity);
    if (totalMinor < decimalSarToMinor(String(this.provider.minAmount)) || totalMinor > 9_999_999_999n) {
      throw new BadRequestException('إجمالي الطلب خارج حدود بوابة الدفع.');
    }
    return { unitMinor, totalMinor };
  }

  async quote(courseId: string, quantity: number, now = new Date()) {
    if (!(await this.availability()).enabled) throw new NotFoundException('شراء المقاعد غير متاح حاليًا.');
    const course = await this.sellableCourse(this.prisma, courseId, now);
    if (course.seats !== null) await assertBootcampCapacity(this.prisma, courseId, quantity, now);
    const { unitMinor, totalMinor } = this.amounts(course.price, quantity);
    return { courseTitle: course.title, quantity, unitMinor: unitMinor.toString(), totalMinor: totalMinor.toString(), currency: 'SAR' };
  }

  private view(order: Order, now = new Date()) {
    const status = orderState(order, now);
    const invites = order.invites.map((invite) => ({
      id: invite.id, email: invite.email, expiresAt: invite.expiresAt,
      status: invite.claimedAt ? 'CLAIMED' : invite.revokedAt ? 'REVOKED' : invite.expiresAt <= now ? 'EXPIRED' : 'INVITED',
    }));
    return {
      id: order.id, courseId: order.courseId, courseTitle: order.courseTitle, quantity: order.quantity,
      remaining: order.remaining, organization: order.organization, createdAt: order.createdAt, status,
      availableInvites: status === 'READY' ? Math.max(0, order.remaining - invites.filter((row) => row.status === 'INVITED').length) : 0,
      totalMinor: (order.unitMinor * BigInt(order.quantity)).toString(),
      unitMinor: order.unitMinor.toString(), currency: 'SAR',
      paymentId: order.paymentId, paymentUrl: status === 'PAYMENT' ? order.payment.checkoutUrl : null,
      giftRecipientEmail: order.giftRecipientEmail,
      giftActivated: status === 'READY' && Boolean(order.giftRecipientEmail && invites.some((row) => row.email === order.giftRecipientEmail && row.status === 'CLAIMED')),
      invites,
    };
  }

  async list(buyerId: string) {
    const orders = await this.prisma.bootcampSeatOrder.findMany({
      where: { buyerId }, include: orderInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100,
    });
    return orders.map((order) => this.view(order));
  }

  private async own(db: Prisma.TransactionClient, buyerId: string, id: string) {
    const order = await db.bootcampSeatOrder.findFirst({ where: { id, buyerId }, include: orderInclude });
    if (!order) throw new NotFoundException('طلب المقاعد غير موجود.');
    return order;
  }

  async detail(buyerId: string, id: string) {
    return this.view(await this.own(this.prisma, buyerId, id));
  }

  async create(buyerId: string, input: OrderInput, now = new Date()) {
    const organization = input.organization?.trim() || null;
    const giftEmail = input.gift?.email.trim().toLowerCase() ?? null;
    const giftMessage = input.gift?.message?.trim() || null;
    const giftViaInvite = input.giftViaInvite === true;
    if ((giftEmail || giftViaInvite) && input.quantity !== 1) throw new BadRequestException('الإهداء يخص مقعدًا واحدًا.');
    if (giftEmail && giftViaInvite) throw new BadRequestException('اختر طريقة واحدة لإرسال الإهداء.');
    const matches = (order: Order) => order.courseId === input.courseId && order.quantity === input.quantity &&
      order.organization === organization && order.giftRecipientEmail === giftEmail && order.giftMessage === giftMessage &&
      isGiftViaInvite(order.payment.metadata) === giftViaInvite &&
      (order.unitMinor * BigInt(order.quantity)).toString() === input.expectedTotalMinor;
    const replay = (order: Order) => {
      if (!matches(order)) throw new ConflictException('توجد عملية سابقة لهذا المعسكر بشروط مختلفة. راجع طلبات المقاعد أولًا.');
      return this.view(order);
    };
    const key = { buyerId_requestId: { buyerId, requestId: input.requestId } };
    const saved = await this.prisma.bootcampSeatOrder.findUnique({ where: key, include: orderInclude });
    if (saved) return replay(saved);
    const availability = await this.availability();
    if (!availability.enabled) throw new NotFoundException('شراء المقاعد غير متاح حاليًا.');
    if (giftEmail && !availability.directGift) throw new ConflictException('الإهداء بالبريد غير متاح حاليًا.');
    const policy = await this.checkouts.policy();
    if (!policy.sendLinkExpiry || policy.mode !== 'live') throw new ConflictException('لا يمكن حجز المقاعد حاليًا.');
    const mentorSharePct = await this.pricing.mentorSharePct();
    const result = await this.prisma.$transaction(async (tx) => {
      const requestLock = `etra:seat-order:${buyerId}:${input.requestId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${requestLock}, 0))`;
      await lockBootcampCapacity(tx, input.courseId);
      const prior = await tx.bootcampSeatOrder.findUnique({ where: key, include: orderInclude });
      if (prior) return { prior };
      const open = await tx.bootcampSeatOrder.findFirst({
        where: { buyerId, courseId: input.courseId, payment: waitingPayment },
        include: orderInclude,
        orderBy: { createdAt: 'desc' },
      });
      if (open) return { prior: open };
      const course = await this.sellableCourse(tx, input.courseId, now);
      const recipient = giftEmail ? await tx.user.findUnique({
        where: { email: giftEmail }, select: { id: true, role: true, status: true, deletedAt: true, emailVerifiedAt: true },
      }) : null;
      if (giftEmail && (!recipient || recipient.id === buyerId || recipient.role !== 'STUDENT' ||
        recipient.status !== 'ACTIVE' || recipient.deletedAt || !recipient.emailVerifiedAt ||
        !(await this.canGiftSeat(tx, recipient.id, course.id, now)))) {
        throw new ConflictException('تعذّر تجهيز مقعد لهذا البريد. تأكّد من بريد الطالب الموثّق ومن إتاحة التسجيل له.');
      }
      const { unitMinor, totalMinor } = this.amounts(course.price, input.quantity);
      if (input.expectedTotalMinor !== totalMinor.toString()) throw new ConflictException('تغيّر السعر. راجع الإجمالي المحدّث قبل الدفع.');
      if (course.seats !== null) await assertBootcampCapacity(tx, course.id, input.quantity, now);
      const id = randomUUID();
      const amount = minorToDecimalSar(totalMinor);
      const payment = await tx.payment.create({
        data: {
          userId: buyerId, type: 'ONE_TIME', status: 'PENDING', provider: this.provider.name,
          amount, originalAmount: amount, currency: 'SAR',
          description: `شراء ${input.quantity} مقعد — ${course.title}`,
          metadata: { product: PURCHASED, productId: id, returnPath: '/student/seat-orders', ...(giftViaInvite ? { giftViaInvite } : {}) },
          checkoutKey: `seat-order:${buyerId}:${course.id}`,
          checkoutExpiresAt: new Date(now.getTime() + policy.ttlMs),
          earningMentorId: course.mentorId,
          mentorSharePctSnapshot: course.mentorId ? mentorSharePct : null,
          mentorShareAmount: mentorShareOnCash(totalMinor, course.mentorId ? mentorSharePct : null),
        },
      });
      const order = await tx.bootcampSeatOrder.create({
        data: {
          id, buyerId, courseId: course.id, paymentId: payment.id, requestId: input.requestId,
          organization, courseTitle: course.title, unitMinor, quantity: input.quantity, remaining: input.quantity,
          giftRecipientId: recipient?.id, giftRecipientEmail: giftEmail, giftMessage,
        },
        include: orderInclude,
      });
      return { created: order };
    });
    if (result.prior) return replay(result.prior);
    const order = result.created!;
    const payment = await this.payments.openBootcampSeatCheckout(order.payment, order.courseId, order.quantity);
    return this.view({ ...order, payment });
  }

  private ready(order: Order, now: Date) {
    if (orderState(order, now) !== 'READY') throw new ConflictException('الطلب غير متاح لتوزيع المقاعد.');
  }

  async invite(buyerId: string, orderId: string, email: string, now = new Date()) {
    const initial = await this.own(this.prisma, buyerId, orderId);
    return this.locks.run(initial.paymentId, () => this.prisma.$transaction(async (tx) => {
      const order = await this.own(tx, buyerId, orderId);
      this.ready(order, now);
      const target = email.trim().toLowerCase();
      const live = { orderId, claimedAt: null, revokedAt: null, expiresAt: { gt: now } };
      const existing = await tx.bootcampSeatInvite.findFirst({ where: { ...live, email: target }, select: { id: true } });
      if (existing) throw new ConflictException('توجد دعوة سارية لهذا البريد. ألغِها أولًا لإنشاء رابط جديد.');
      if (await tx.bootcampSeatInvite.count({ where: live }) >= order.remaining) {
        throw new ConflictException('وزّعت جميع المقاعد المتبقية بالفعل.');
      }
      const course = await tx.course.findFirst({ where: { id: order.courseId, status: 'PUBLISHED', deletedAt: null } });
      if (!course) throw new ConflictException('المعسكر غير متاح حاليًا.');
      const expiresAt = new Date(Math.min(now.getTime() + 7 * DAY_MS, enrollmentAccessWindow(course, now).expiresAt.getTime()));
      if (expiresAt <= now) throw new ConflictException('انتهت مدة الوصول إلى هذا المعسكر.');
      const token = randomBytes(32).toString('base64url');
      const invite = await tx.bootcampSeatInvite.create({
        data: { orderId, email: target, tokenHash: tokenHash(token), expiresAt },
        select: inviteSelect,
      });
      return { id: invite.id, token, expiresAt: invite.expiresAt };
    }));
  }

  async cancelInvite(buyerId: string, orderId: string, inviteId: string, now = new Date()) {
    const initial = await this.own(this.prisma, buyerId, orderId);
    return this.locks.run(initial.paymentId, async () => {
      const result = await this.prisma.bootcampSeatInvite.updateMany({
        where: { id: inviteId, orderId, claimedAt: null, revokedAt: null }, data: { revokedAt: now },
      });
      if (!result.count) throw new ConflictException('الدعوة غير قابلة للإلغاء.');
      return { cancelled: true };
    });
  }

  async claim(studentId: string, token: string, now = new Date()) {
    const hash = tokenHash(token);
    const target = await this.prisma.bootcampSeatInvite.findUnique({
      where: { tokenHash: hash }, select: { order: { select: { paymentId: true } } },
    });
    if (!target) throw new NotFoundException('الدعوة غير متاحة.');
    const result = await this.locks.run(target.order.paymentId, () => this.prisma.$transaction(async (tx) => {
      const invite = await tx.bootcampSeatInvite.findUnique({
        where: { tokenHash: hash }, include: { order: { include: orderInclude }, grant: true },
      });
      const user = await tx.user.findFirst({
        where: { id: studentId, role: 'STUDENT', status: 'ACTIVE', deletedAt: null, emailVerifiedAt: { not: null } },
        select: { email: true },
      });
      if (!invite || !user || user.email.toLowerCase() !== invite.email) {
        throw new ForbiddenException('استخدم حساب الطالب بالبريد الموثّق الذي أُنشئت له الدعوة.');
      }
      const order = invite.order;
      this.ready(order, now);
      if (invite.claimedAt && invite.grant?.studentId === studentId && !invite.grant.revokedAt) {
        return { courseId: order.courseId, grant: null };
      }
      if (invite.claimedAt || invite.revokedAt || invite.expiresAt <= now || order.remaining < 1) {
        throw new ConflictException('الدعوة منتهية أو غير متاحة.');
      }
      await lockCourseAccess(tx, studentId, order.courseId);
      const competing = await tx.payment.findFirst({
        where: {
          userId: studentId, courseId: order.courseId, type: 'ONE_TIME',
          OR: [{ status: 'PAID' }, { ...waitingPayment, OR: [{ checkoutKey: { not: null } }, { moyasarPaymentId: { not: null } }] }],
        }, select: { id: true },
      });
      if (competing) throw new ConflictException('لديك عملية شراء لهذا المعسكر بالفعل. راجعها قبل قبول المقعد.');
      const grant = await this.grants.grantInTransaction(tx, {
        studentId, courseId: order.courseId, reason: 'مقعد مدفوع من طلب إهداء أو جهة',
      }, null, new Prisma.Decimal(minorToDecimalSar(order.unitMinor)));
      await tx.bootcampSeatInvite.update({ where: { id: invite.id }, data: { claimedAt: now, grantId: grant.id } });
      await tx.bootcampSeatOrder.update({ where: { id: order.id }, data: { remaining: { decrement: 1 } } });
      return { courseId: order.courseId, grant };
    }));
    if (result.grant) await this.grants.syncGrantedSeat(result.grant);
    return { courseId: result.courseId };
  }

  async grant(payment: Payment) {
    const grant = await this.prisma.$transaction(async (tx) => {
      const order = await tx.bootcampSeatOrder.findUniqueOrThrow({ where: { paymentId: payment.id } });
      if (order.buyerId !== payment.userId || payment.status !== 'PAID' || payment.currency !== 'SAR' ||
        order.unitMinor * BigInt(order.quantity) !== decimalSarToMinor(payment.amount.toString())) {
        throw new ConflictException('دفعة لا تطابق طلب المقاعد.');
      }
      if (order.readyAt) return;
      await lockBootcampCapacity(tx, order.courseId);
      // A confirmed late payment cannot reclaim seats already sold after the hold ended.
      if (payment.checkoutClosedAt) await assertBootcampCapacity(tx, order.courseId, order.remaining, new Date());
      await tx.bootcampSeatOrder.update({ where: { id: order.id }, data: { readyAt: new Date() } });
      if (!order.giftRecipientId || !order.giftRecipientEmail) return;
      const recipient = await tx.user.findFirst({
        where: { id: order.giftRecipientId, email: order.giftRecipientEmail, role: 'STUDENT', status: 'ACTIVE', deletedAt: null, emailVerifiedAt: { not: null } },
        select: { id: true },
      });
      if (!recipient) return;
      await lockCourseAccess(tx, recipient.id, order.courseId);
      if (!(await this.canGiftSeat(tx, recipient.id, order.courseId, new Date()))) return;
      const course = await tx.course.findFirst({ where: { id: order.courseId, status: 'PUBLISHED', deletedAt: null } });
      if (!course || (course.deliveryMode === 'LIVE' && course.endsAt && course.endsAt <= new Date())) return;
      const activated = await this.grants.grantInTransaction(tx, {
        studentId: recipient.id, courseId: order.courseId, reason: 'مقعد مدفوع من إهداء مباشر',
      }, null, new Prisma.Decimal(minorToDecimalSar(order.unitMinor)));
      const enrollment = await tx.enrollment.findUniqueOrThrow({
        where: { studentId_courseId: { studentId: recipient.id, courseId: order.courseId } },
        select: { id: true, accessStartsAt: true, expiresAt: true },
      });
      const buyer = await tx.user.findUniqueOrThrow({ where: { id: order.buyerId }, select: { fullName: true } });
      const now = new Date();
      await tx.bootcampSeatInvite.create({ data: {
        orderId: order.id, email: order.giftRecipientEmail, tokenHash: tokenHash(randomUUID()),
        expiresAt: now, claimedAt: now, grantId: activated.id,
      } });
      await tx.bootcampSeatOrder.update({ where: { id: order.id }, data: { remaining: 0 } });
      await tx.lifecycleMessage.create({ data: {
        userId: recipient.id, enrollmentId: enrollment.id, kind: 'seat_gift', category: 'SERVICE',
        dedupeKey: `seat-gift:${activated.id}`,
        data: {
          courseId: course.id, courseTitle: order.courseTitle, grantId: activated.id,
          senderName: buyer.fullName, recipientEmail: order.giftRecipientEmail, giftMessage: order.giftMessage,
          ...(enrollment.expiresAt ? { expiresAt: enrollment.expiresAt.toISOString() } : {}),
          ...(enrollment.accessStartsAt ? { accessStartsAt: enrollment.accessStartsAt.toISOString() } : {}),
        },
      } });
      return activated;
    });
    if (grant) await this.grants.syncGrantedSeat(grant);
  }

  private async canGiftSeat(tx: Prisma.TransactionClient, studentId: string, courseId: string, now: Date) {
    const enrollment = await tx.enrollment.findUnique({ where: { studentId_courseId: { studentId, courseId } } });
    if (isActiveEnrollment(enrollment, now) || hasAccessExpired(enrollment, now)) return false;
    const payment = await tx.payment.findFirst({
      where: { userId: studentId, courseId, type: 'ONE_TIME', OR: [
        { status: 'PAID' }, { ...waitingPayment, OR: [{ checkoutKey: { not: null } }, { moyasarPaymentId: { not: null } }] },
      ] },
      select: { id: true },
    });
    return !payment;
  }

  async revoke(payment: Payment) {
    const order = await this.prisma.bootcampSeatOrder.findUniqueOrThrow({
      where: { paymentId: payment.id },
      select: { id: true, invites: { where: { grantId: { not: null } }, select: { grantId: true } } },
    });
    await this.prisma.bootcampSeatInvite.updateMany({
      where: { orderId: order.id, claimedAt: null, revokedAt: null }, data: { revokedAt: new Date() },
    });
    for (const { grantId } of order.invites) {
      if (grantId) await this.grants.revoke(grantId, null);
    }
  }
}
