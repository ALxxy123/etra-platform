import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AmbassadorProfile,
  CommissionStatus,
  Referral,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';

@Injectable()
export class AmbassadorsService {
  constructor(private readonly prisma: PrismaService) {}

  findByCode(code: string): Promise<AmbassadorProfile | null> {
    return this.prisma.ambassadorProfile.findFirst({
      where: { code, isActive: true, deletedAt: null },
    });
  }

  /**
   * يسجّل إحالة لاشتراك جديد بعمولة ثابتة = commissionPerSubscription.
   * يُستدعى من PaymentsService عند نجاح اشتراك بكود سفير.
   */
  async recordReferral(params: {
    ambassadorId: string;
    subscriptionId: string;
    referredUserId: string;
  }): Promise<Referral> {
    const profile = await this.prisma.ambassadorProfile.findUnique({
      where: { id: params.ambassadorId },
    });
    if (!profile) throw new NotFoundException('السفير غير موجود');

    return this.prisma.referral.create({
      data: {
        ambassadorId: params.ambassadorId,
        subscriptionId: params.subscriptionId,
        referredUserId: params.referredUserId,
        commissionAmount: profile.commissionPerSubscription,
        status: 'PENDING',
      },
    });
  }

  /** لوحة السفير: إجمالي المشتركين (نشط + ملغى) والأرباح المستحقة */
  async getDashboard(userId: string) {
    const profile = await this.requireProfile(userId);

    const [total, active, cancelled, pendingAgg, paidAgg] = await this.prisma.$transaction([
      this.prisma.referral.count({ where: { ambassadorId: profile.id } }),
      this.prisma.referral.count({
        where: { ambassadorId: profile.id, subscription: { status: 'ACTIVE' } },
      }),
      this.prisma.referral.count({
        where: {
          ambassadorId: profile.id,
          subscription: { status: 'CANCELLED' },
        },
      }),
      this.prisma.referral.aggregate({
        where: { ambassadorId: profile.id, status: { in: ['PENDING', 'APPROVED'] } },
        _sum: { commissionAmount: true },
      }),
      this.prisma.referral.aggregate({
        where: { ambassadorId: profile.id, status: 'PAID' },
        _sum: { commissionAmount: true },
      }),
    ]);

    return {
      code: profile.code,
      commissionPerSubscription: profile.commissionPerSubscription,
      totalReferrals: total,
      activeReferrals: active,
      cancelledReferrals: cancelled, // تبقى للتاريخ المالي
      pendingEarnings: pendingAgg._sum.commissionAmount ?? 0,
      paidEarnings: paidAgg._sum.commissionAmount ?? 0,
    };
  }

  /** قائمة كل من اشترك عبر السفير (نشط وملغى) */
  async listReferrals(userId: string) {
    const profile = await this.requireProfile(userId);
    return this.prisma.referral.findMany({
      where: { ambassadorId: profile.id },
      orderBy: { createdAt: 'desc' },
      include: {
        subscription: {
          select: {
            plan: true,
            status: true,
            createdAt: true,
            user: { select: { fullName: true, email: true } },
          },
        },
      },
    });
  }

  async listPayouts(userId: string) {
    const profile = await this.requireProfile(userId);
    return this.prisma.ambassadorPayout.findMany({
      where: { ambassadorId: profile.id },
      orderBy: { createdAt: 'desc' },
    });
  }

  listProfilesForAdmin() {
    return this.prisma.ambassadorProfile.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { fullName: true, email: true, status: true } },
        _count: { select: { referrals: true, payouts: true } },
      },
    });
  }

  async updateReferralStatus(
    referralId: string,
    status: Extract<CommissionStatus, 'APPROVED' | 'CANCELLED'>,
  ): Promise<Referral> {
    const referral = await this.prisma.referral.findUnique({
      where: { id: referralId },
    });
    if (!referral) throw new NotFoundException('الإحالة غير موجودة');
    return this.prisma.referral.update({
      where: { id: referralId },
      data: { status },
    });
  }

  async createPayout(params: {
    ambassadorId: string;
    amount: number;
    reference?: string;
  }) {
    const profile = await this.prisma.ambassadorProfile.findUnique({
      where: { id: params.ambassadorId },
    });
    if (!profile) throw new NotFoundException('السفير غير موجود');

    return this.prisma.ambassadorPayout.create({
      data: {
        ambassadorId: params.ambassadorId,
        amount: params.amount,
        reference: params.reference,
        status: 'PENDING',
      },
    });
  }

  private async requireProfile(userId: string): Promise<AmbassadorProfile> {
    const profile = await this.prisma.ambassadorProfile.findUnique({
      where: { userId },
    });
    if (!profile) throw new ForbiddenException('لا تملك ملف سفير');
    return profile;
  }
}
