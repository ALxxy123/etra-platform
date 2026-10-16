import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, Subscription, SubscriptionPlan } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';

const PLAN_DURATION_DAYS: Record<SubscriptionPlan, number> = {
  MONTHLY: 30,
  YEARLY: 365,
};

@Injectable()
export class SubscriptionsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * هل لدى المستخدم اشتراك يمنحه وصولاً الآن؟ يمنع شراء اشتراك ثانٍ متوازٍ
   * (دفعتان مقابل وصول واحد). المُلغى الذي لم تنتهِ فترته يبقى محتسباً —
   * العميل دفع عنها فعلاً.
   */
  async hasActiveSubscription(userId: string): Promise<boolean> {
    const now = new Date();
    const active = await this.prisma.subscription.findFirst({
      where: {
        userId,
        OR: [
          { status: 'ACTIVE' },
          { status: 'CANCELLED', currentPeriodEnd: { gt: now } },
        ],
      },
      select: { id: true },
    });
    return active !== null;
  }

  /** ينشئ اشتراكاً معلّقاً (PENDING) بانتظار الدفع */
  createPending(params: {
    userId: string;
    plan: SubscriptionPlan;
    amount: number;
    ambassadorId?: string;
    ambassadorCode?: string;
  }, db: Prisma.TransactionClient = this.prisma): Promise<Subscription> {
    return db.subscription.create({
      data: {
        userId: params.userId,
        plan: params.plan,
        amount: params.amount,
        status: 'PENDING',
        ambassadorId: params.ambassadorId,
        ambassadorCode: params.ambassadorCode,
        referredUserId: params.ambassadorId ? params.userId : undefined,
      },
    });
  }

  /** يفعّل الاشتراك بعد نجاح الدفع */
  async activate(subscriptionId: string): Promise<Subscription> {
    const sub = await this.prisma.subscription.findUnique({
      where: { id: subscriptionId },
    });
    if (!sub) throw new NotFoundException('الاشتراك غير موجود');
    if (sub.status === 'ACTIVE') return sub;

    const now = new Date();
    const end = new Date(
      now.getTime() + PLAN_DURATION_DAYS[sub.plan] * 24 * 60 * 60 * 1000,
    );
    return this.prisma.subscription.update({
      where: { id: subscriptionId },
      data: {
        status: 'ACTIVE',
        startedAt: now,
        currentPeriodStart: now,
        currentPeriodEnd: end,
      },
    });
  }

  /**
   * يجدّد دورة اشتراك قائمة بعد نجاح فاتورة التجديد لدى البوابة.
   * يمدّ الدورة من نهايتها الحالية (لا من «الآن») حتى لا تضيع أيام،
   * ويعيد تفعيل اشتراك منتهٍ إن جدّده المستخدم.
   */
  async renew(
    subscriptionId: string,
    periodEnd?: Date,
    providerSubscriptionId?: string,
  ): Promise<Subscription> {
    const sub = await this.prisma.subscription.findUnique({
      where: { id: subscriptionId },
    });
    if (!sub) throw new NotFoundException('الاشتراك غير موجود');

    const now = new Date();
    const start =
      sub.currentPeriodEnd && sub.currentPeriodEnd > now
        ? sub.currentPeriodEnd
        : now;
    const end =
      periodEnd ??
      new Date(
        start.getTime() + PLAN_DURATION_DAYS[sub.plan] * 24 * 60 * 60 * 1000,
      );

    return this.prisma.subscription.update({
      where: { id: subscriptionId },
      data: {
        status: 'ACTIVE',
        currentPeriodStart: start,
        currentPeriodEnd: end,
        ...(providerSubscriptionId
          ? { moyasarSubscriptionId: providerSubscriptionId }
          : {}),
      },
    });
  }

  /** يربط اشتراك إترا بمعرّف الاشتراك لدى البوابة (يُستخدم لاحقاً لمطابقة الأحداث) */
  async linkProviderSubscription(
    subscriptionId: string,
    providerSubscriptionId: string,
  ): Promise<void> {
    await this.prisma.subscription.updateMany({
      where: { id: subscriptionId, moyasarSubscriptionId: null },
      data: { moyasarSubscriptionId: providerSubscriptionId },
    });
  }

  findByProviderSubscriptionId(
    providerSubscriptionId: string,
  ): Promise<Subscription | null> {
    return this.prisma.subscription.findFirst({
      where: { moyasarSubscriptionId: providerSubscriptionId },
    });
  }

  /** إلغاء صادر من البوابة نفسها (webhook) — بلا تحقق ملكية */
  async cancelFromProvider(subscriptionId: string): Promise<Subscription> {
    return this.prisma.subscription.update({
      where: { id: subscriptionId },
      data: { status: 'CANCELLED', cancelledAt: new Date(), autoRenew: false },
    });
  }

  /**
   * يلغي الاشتراك. مهم: لا نحذف الاشتراك ولا الإحالة المرتبطة —
   * تبقى بحالة CANCELLED للتاريخ المالي للسفير.
   */
  async cancel(userId: string, subscriptionId: string): Promise<Subscription> {
    const sub = await this.prisma.subscription.findFirst({
      where: { id: subscriptionId, userId },
    });
    if (!sub) throw new NotFoundException('الاشتراك غير موجود');

    return this.prisma.subscription.update({
      where: { id: subscriptionId },
      data: { status: 'CANCELLED', cancelledAt: new Date(), autoRenew: false },
    });
  }

  async cancelByAdmin(subscriptionId: string): Promise<Subscription> {
    const sub = await this.prisma.subscription.findUnique({
      where: { id: subscriptionId },
    });
    if (!sub) throw new NotFoundException('الاشتراك غير موجود');
    return this.prisma.subscription.update({
      where: { id: subscriptionId },
      data: { status: 'CANCELLED', cancelledAt: new Date(), autoRenew: false },
    });
  }

  getMine(userId: string) {
    return this.prisma.subscription.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getActive(userId: string): Promise<Subscription | null> {
    return this.prisma.subscription.findFirst({
      where: { userId, status: 'ACTIVE', currentPeriodEnd: { gt: new Date() } },
      orderBy: { currentPeriodEnd: 'desc' },
    });
  }

  listAllForAdmin() {
    return this.prisma.subscription.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        user: { select: { fullName: true, email: true } },
        referral: { select: { status: true, commissionAmount: true } },
      },
    });
  }

  async adminSummary() {
    const [active, pending, cancelled, expired, revenue] =
      await this.prisma.$transaction([
        this.prisma.subscription.count({ where: { status: 'ACTIVE' } }),
        this.prisma.subscription.count({ where: { status: 'PENDING' } }),
        this.prisma.subscription.count({ where: { status: 'CANCELLED' } }),
        this.prisma.subscription.count({ where: { status: 'EXPIRED' } }),
        this.prisma.payment.aggregate({
          where: { type: 'SUBSCRIPTION', status: 'PAID' },
          _sum: { amount: true },
          _count: true,
        }),
      ]);

    return {
      active,
      pending,
      cancelled,
      expired,
      paidSubscriptionCount: revenue._count,
      subscriptionRevenue: revenue._sum.amount ?? 0,
    };
  }
}
