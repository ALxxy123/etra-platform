import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { randomBytes } from 'node:crypto';
import type {
  AmbassadorEarning,
  AmbassadorProfile,
  CommissionStatus,
  Payment,
  PayoutStatus,
  Referral,
  Prisma,
} from '@prisma/client';
import { REFUND_WINDOW_DAYS, ROLES } from '@etra/constants';
import type { AmbassadorApplicationInput } from '@etra/validators';
import { AuthService } from '../auth/auth.service';
import { MailService } from '../mail/mail.service';
import {
  ambassadorApplicationApprovedEmail,
  ambassadorApplicationRejectedEmail,
  webOrigin,
} from '../mail/mail.templates';
import { PrismaService } from '../../database/prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { AMBASSADOR_AUDIT, AmbassadorAuditService } from './ambassador-audit.service';
import { AmbassadorDiscountService } from './ambassador-discount.service';
import { ACTIVE_MEMBERSHIP, ADMITTED_PROFILE, membershipState } from './ambassador-membership';
import {
  availableBalance,
  isPeriodSettled,
  nextTier,
  normalizeAmbassadorCode,
  normalizeSaudiIban,
  normalizeTiers,
  periodBounds,
  periodSettlesAt,
  riyadhPeriod,
  tierAmount,
  tierFor,
  type AmbassadorTier,
} from './ambassador-program';

/** نصّ إشعار السفير عند كل حالة صرف. */
const PAYOUT_NOTICE: Record<
  'PROCESSING' | 'PAID' | 'FAILED',
  { title: string; message: string }
> = {
  PROCESSING: {
    title: 'طلب الصرف قيد التنفيذ',
    message: 'اعتُمد طلب صرف عمولاتك وهو قيد التحويل',
  },
  PAID: {
    title: 'تم صرف عمولاتك',
    message: 'حُوّل مبلغ عمولاتك',
  },
  FAILED: {
    title: 'تعذّر صرف العمولة',
    message: 'لم يكتمل طلب الصرف وعاد المبلغ إلى رصيدك',
  },
};

/** إجابات النموذج المشتركة + البريد (من الحساب أو من النموذج العام). */
export type ApplyInput = AmbassadorApplicationInput & { email?: string };

export type TriageInput = {
  shortlisted?: boolean;
  rating?: number;
  internalNote?: string | null;
};

export type BankDetailsInput = {
  accountName: string;
  bankName: string;
  iban: string;
};

const money = (value: unknown) => Math.round(Number(value ?? 0) * 100) / 100;

// Legacy ambassador-role accounts were assigned by an administrator. Students
// and mentors need an approved application, even if an old profile still exists.
/** الأدوار التي يُقبل أصحابها سفراء — حسابات الإدارة والمالية خارجها. */
const AMBASSADOR_ELIGIBLE_ROLES: readonly string[] = ['STUDENT', 'MENTOR', 'AMBASSADOR'];

/** «سارة م.» — يكفي السفير ليعرف أن العملية حقيقية، ولا يكشف هوية المشتري. */
export function maskBuyerName(fullName: string | null | undefined): string {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'مشترٍ';
  const [first, ...rest] = parts;
  const last = rest.at(-1);
  // «المطيري» ⇐ «م.» لا «ا.»: أداة التعريف ليست حرفاً مميّزاً.
  return last
    ? `${first} ${last.replace(/^ال(?=.)/, '').slice(0, 1)}.`
    : first!;
}

function maskIban(iban: string | null | undefined): string | null {
  return iban ? `${iban.slice(0, 4)} •••• ${iban.slice(-4)}` : null;
}

@Injectable()
export class AmbassadorsService {
  private readonly logger = new Logger(AmbassadorsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly settings?: SettingsService,
    @Optional() private readonly auth?: AuthService,
    @Optional() private readonly mail?: MailService,
    @Optional() private readonly discounts?: AmbassadorDiscountService,
    @Optional() private readonly audit?: AmbassadorAuditService,
  ) {}

  // ───────────────────────────── الإعداد ─────────────────────────────

  /** شروط البرنامج كما تعرضها الصفحة العامة ولوحة السفير. */
  async programConfig(): Promise<{
    open: boolean;
    tiers: AmbassadorTier[];
    minPayout: number;
    refundWindowDays: number;
  }> {
    const all = this.settings ? await this.settings.getAll() : null;
    const tiers = all
      ? normalizeTiers(
          ([1, 2, 3, 4] as const).map((i) => ({
            minSales: all[`ambassadors.tier${i}.minSales`],
            amount: all[`ambassadors.tier${i}.amount`],
          })),
        )
      : normalizeTiers([
          { minSales: 5, amount: 75 },
          { minSales: 10, amount: 150 },
          { minSales: 20, amount: 300 },
          { minSales: 30, amount: 450 },
        ]);
    return {
      open: all ? all['registration.ambassadorOpen'] : true,
      tiers,
      minPayout: all ? all['ambassadors.minPayout'] : 100,
      refundWindowDays: REFUND_WINDOW_DAYS,
    };
  }

  findByCode(code: string): Promise<AmbassadorProfile | null> {
    return this.prisma.ambassadorProfile.findFirst({
      where: { ...ADMITTED_PROFILE, code, isActive: true, deletedAt: null },
    });
  }

  // ─────────────────────────── ربط الشراء ───────────────────────────

  /**
   * الرمز الذي يُحفظ على الدفعة — أو `null`. يُرفض بصمت (لا خطأ للمشتري):
   * رمز غير صالح أو سفير موقوف أو شراء السفير لنفسه أو منتج غير مؤهَّل.
   * المشتري لا يتعطّل شراؤه أبداً بسبب رابط.
   */
  async attributionFor(
    rawCode: unknown,
    buyerId: string,
    course: { ambassadorEligible?: boolean | null },
    couponCode?: string | null,
  ): Promise<string | null> {
    const code = normalizeAmbassadorCode(rawCode);
    if (!code || course.ambassadorEligible === false) return null;
    const profile = await this.findByCode(code);
    if (!profile || profile.userId === buyerId) return null;
    // شراء بكود السفير الشخصي (هدية الخصم) لا يُنسب لأي سفير: لا إحالة ذاتية
    // ولا تبادل إحالات بين سفيرين لرفع الشرائح بمشتريات مخفّضة.
    if (await this.isPersonalDiscountCode(couponCode)) return null;
    return profile.code;
  }

  /** هل الكوبون كود سفير شخصي؟ يُسأل عن نوعه فقط، لا عن أهليته. */
  async isPersonalDiscountCode(couponCode?: string | null): Promise<boolean> {
    const code = couponCode?.trim().toUpperCase();
    if (!code) return false;
    const coupon = await this.prisma.coupon.findUnique({
      where: { code },
      select: { kind: true },
    });
    return coupon?.kind === 'AMBASSADOR_PERSONAL';
  }

  /**
   * تُستدعى من تسوية الدفعة. متكرّرة الأمان: الدفعة الواحدة عملية واحدة
   * (`paymentId` فريد)، فإعادة التسوية بعد فشل جزئي لا تضاعف العدّ.
   */
  async recordSale(payment: Payment): Promise<void> {
    if (!payment.ambassadorCode || payment.type !== 'ONE_TIME') return;
    const amount = money(payment.amount);
    // «المدفوعة والمحصّلة فعلاً»: الشراء المجاني بعد الخصم لا يُحتسب.
    if (amount <= 0 || (payment.metadata as Record<string, unknown> | null)?.gatewayWaived === true) return;
    const profile = await this.prisma.ambassadorProfile.findFirst({
      where: { code: payment.ambassadorCode, deletedAt: null },
    });
    if (!profile || profile.userId === payment.userId) return;
    // دفاع ثانٍ عند التسوية: دفعة خُصمت بكود سفير شخصي لا تصير عملية إحالة
    // مهما كان مصدر `ambassadorCode` المحفوظ عليها.
    if (payment.couponId) {
      const coupon = await this.prisma.coupon.findUnique({
        where: { id: payment.couponId },
        select: { kind: true },
      });
      if (coupon?.kind === 'AMBASSADOR_PERSONAL') return;
    }
    if (payment.courseId) {
      const course = await this.prisma.course.findUnique({
        where: { id: payment.courseId },
        select: { ambassadorEligible: true },
      });
      if (course && !course.ambassadorEligible) return;
    }
    const paidAt = payment.paidAt ?? new Date();
    const { tiers } = await this.programConfig();
    const recorded = await this.withAmbassadorLock(profile.id, async (tx) => {
      const current = await tx.payment.findUnique({
        where: { id: payment.id },
      });
      if (current?.status !== 'PAID') return false;
      const existing = await tx.ambassadorSale.findUnique({
        where: { paymentId: payment.id },
      });
      if (!existing) {
        await tx.ambassadorSale.create({
          data: {
            ambassadorId: profile.id,
            paymentId: payment.id,
            buyerId: payment.userId,
            courseId: payment.courseId,
            amount,
            paidAt,
          },
        });
      }
      // Also repair an earning when this is a retry after a partial failure.
      await this.reconcilePeriod(tx, profile.id, riyadhPeriod(paidAt), tiers);
      return !existing || existing.status === 'ACTIVE';
    });
    if (!recorded) return;
    await this.notifications.create({
      userId: profile.userId,
      type: 'COMMISSION',
      title: 'عملية شراء جديدة عبر رابطك',
      message:
        'تُحتسب في شريحة هذا الشهر بعد انقضاء مهلة الاسترداد. تابع تقدّمك من لوحة السفير.',
      data: { paymentId: payment.id },
      dedupeKey: `ambassador-sale:${payment.id}`,
    });
  }

  /**
   * تُستدعى من استرداد الدفعة: العملية تخرج من العدّ. وإن كان شهرها قد
   * احتُسب (معسكر مباشر يُسترد قبل انطلاقه بعد انقضاء الشهر) يُعاد حساب عمولة
   * ذلك الشهر، فينقص الرصيد — وما صُرف زيادةً يُقتطع من العمولات القادمة.
   */
  async voidSale(paymentId: string): Promise<void> {
    const sale = await this.prisma.ambassadorSale.findUnique({
      where: { paymentId },
    });
    if (!sale) return;
    const { tiers } = await this.programConfig();
    await this.withAmbassadorLock(sale.ambassadorId, async (tx) => {
      await tx.ambassadorSale.updateMany({
        where: { id: sale.id, status: 'ACTIVE' },
        data: { status: 'VOIDED', voidedAt: new Date() },
      });
      await this.reconcilePeriod(
        tx,
        sale.ambassadorId,
        riyadhPeriod(sale.paidAt),
        tiers,
      );
    });
  }

  private countActiveSales(ambassadorId: string, period: string) {
    const { start, end } = periodBounds(period);
    return this.prisma.ambassadorSale.count({
      where: {
        ambassadorId,
        status: 'ACTIVE',
        payment: { status: 'PAID' },
        paidAt: { gte: start, lt: end },
      },
    });
  }

  // ───────────────────────── احتساب الشهور ─────────────────────────

  /**
   * يحتسب كل شهر انقضت مهلة استرداد آخر يوم فيه ولم يُحتسب بعد. متكرّر
   * الأمان: الصفّ فريد بالسفير والشهر، فتشغيله مرتين لا يضاعف شيئاً.
   */
  async finalizeSettledPeriods(now = new Date()): Promise<number> {
    const { tiers } = await this.programConfig();
    // كل عملية قبل بداية الشهر الذي يحوي (الآن − المهلة) تنتمي لشهر مستحق.
    const boundary = periodBounds(
      riyadhPeriod(new Date(now.getTime() - REFUND_WINDOW_DAYS * 86_400_000)),
    ).start;
    // Query months, not every historical sale. Include voided sales so a month
    // with zero remaining purchases is reconciled as well.
    const periods = await this.prisma.$queryRaw<
      Array<{ ambassadorId: string; period: string }>
    >`
      SELECT DISTINCT "ambassadorId",
        to_char("paidAt" + interval '3 hours', 'YYYY-MM') AS period
      FROM "ambassador_sales" WHERE "paidAt" < ${boundary}
    `;
    let created = 0;
    for (const { ambassadorId, period } of periods) {
      const result = await this.withAmbassadorLock(ambassadorId, (tx) =>
        this.reconcilePeriod(tx, ambassadorId, period, tiers, now),
      );
      if (!result) continue;
      if (result.created) created += 1;
      if (result.earning.noticeSentAt) continue;
      const count = result.earning.qualifiedSales;
      const amount = money(result.earning.amount);
      const profile = await this.prisma.ambassadorProfile.findUnique({
        where: { id: ambassadorId },
        select: { userId: true },
      });
      if (profile) {
        await this.notifications.create({
          userId: profile.userId,
          type: 'COMMISSION',
          title:
            amount > 0 ? 'أُضيفت عمولة شهرية إلى رصيدك' : 'اكتمل احتساب شهرك',
          message:
            amount > 0
              ? `حقّقت ${count} عملية مؤهَّلة في ${period} وأُضيف ${amount} ر.س إلى رصيدك القابل للصرف.`
              : `حقّقت ${count} عملية مؤهَّلة في ${period}، ولم تبلغ أول شريحة بعد. استمر!`,
          data: { period },
          dedupeKey: `ambassador-earning:${ambassadorId}:${period}`,
        });
        await this.withAmbassadorLock(ambassadorId, (tx) =>
          tx.ambassadorEarning.updateMany({
            where: { id: result.earning.id, noticeSentAt: null },
            data: { noticeSentAt: new Date() },
          }),
        );
      }
    }
    return created;
  }

  @Cron('17 5 * * * *', { name: 'ambassador-earnings' })
  async finalizeOnSchedule(): Promise<void> {
    try {
      const created = await this.finalizeSettledPeriods();
      if (created) this.logger.log(`احتُسبت ${created} عمولة شهرية للسفراء`);
    } catch (error) {
      this.logger.error(`تعذّر احتساب عمولات السفراء: ${String(error)}`);
    }
  }

  // ─────────────────────────── السفير نفسه ───────────────────────────

  /** حالة المستخدم في البرنامج: سفير، أو صاحب طلب، أو لا شيء. */
  async myStatus(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, status: true, deletedAt: true },
    });
    const [profile, application, config] = await Promise.all([
      this.prisma.ambassadorProfile.findFirst({
        where: { ...ADMITTED_PROFILE, userId },
      }),
      this.prisma.ambassadorApplication.findFirst({
        // الطلب العام بلا حساب يُعرف ببريده: من قدّم ثم سجّل يرى حالة طلبه.
        where: { OR: [{ userId }, ...(user ? [{ email: user.email.toLowerCase() }] : [])] },
        orderBy: { createdAt: 'desc' },
        select: { id: true, status: true, reviewNote: true, createdAt: true },
      }),
      this.programConfig(),
    ]);
    const membership = membershipState(profile && user ? { ...profile, user } : null);
    return {
      isAmbassador: membership === 'ACTIVE',
      suspended: membership === 'SUSPENDED',
      code: membership === 'ACTIVE' ? profile?.code ?? null : null,
      application,
      programOpen: config.open,
    };
  }

  /**
   * طلب انضمام — من حساب (`userId`) أو عام بالبريد. البوّابة حارسٌ حقيقي هنا
   * لا في الواجهة: إخفاء النموذج تحسين عرض، والإغلاق يرفض أي مسار يصل.
   */
  async apply(input: ApplyInput, userId?: string) {
    const config = await this.programConfig();
    if (!config.open) {
      throw new ForbiddenException(
        'استقبال طلبات الانضمام كسفير مغلق حالياً — تابعنا لإعلان فتحه مجدداً.',
      );
    }
    const account = userId
      ? await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } })
      : null;
    const email = (account?.email ?? input.email ?? '').trim().toLowerCase();
    if (!email) throw new BadRequestException('البريد الإلكتروني مطلوب');

    const owner = userId
      ? { id: userId }
      : await this.prisma.user.findFirst({
          where: { email: { equals: email, mode: 'insensitive' }, deletedAt: null },
          select: { id: true },
        });

    const application = await this.prisma.$transaction(async (tx) => {
      // طلبان متزامنان بالبريد نفسه لا يُنشئان طلبين معلّقين، وقفل الحساب
      // نفسه الذي تأخذه المراجعة يمنع التقديم أثناء قبول طلب سابق.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'ambassador:' + email}))`;
      if (owner) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(1292, hashtext(${owner.id}))`;
        const profile = await tx.ambassadorProfile.findFirst({
          where: { ...ADMITTED_PROFILE, userId: owner.id, deletedAt: null },
        });
        if (profile) {
          throw new ConflictException('هذا الحساب مسجّل سفيراً بالفعل — ادخل إلى لوحة السفير.');
        }
      }
      const pending = await tx.ambassadorApplication.findFirst({
        where: {
          status: 'PENDING',
          OR: [{ email }, ...(owner ? [{ userId: owner.id }] : [])],
        },
        select: { id: true },
      });
      if (pending) throw new ConflictException('لديك طلب قيد المراجعة بالفعل بهذا البريد');
      return tx.ambassadorApplication.create({
        data: {
          userId: owner?.id ?? null,
          email,
          fullName: input.fullName,
          phone: input.phone,
          city: input.city,
          isAdult: input.isAdult,
          occupation: input.occupation,
          topics: input.topics,
          platforms: input.platforms,
          primaryLink: input.primaryLink,
          otherLinks: input.otherLinks ?? null,
          channels: [input.primaryLink, input.otherLinks].filter(Boolean).join('\n'),
          followersRange: input.followersRange,
          audienceTypes: input.audienceTypes,
          etraRelation: input.etraRelation,
          hasPriorExperience: input.hasPriorExperience,
          priorExperience: input.hasPriorExperience ? input.priorExperience ?? null : null,
          promotionPlan: input.promotionPlan,
          monthlyGoal: input.monthlyGoal,
          weeklyHours: input.weeklyHours,
          motivation: input.motivation,
          agreedTerms: input.agreedTerms && input.agreedHonesty,
        },
        select: { id: true, status: true, createdAt: true },
      });
    });
    await this.notifications.notifyAdmins({
      type: 'SYSTEM',
      title: 'طلب انضمام جديد لبرنامج السفراء',
      message: `${input.fullName} يطلب الانضمام كسفير.`,
      data: { applicationId: application.id, path: '/admin/ambassadors' },
      dedupeKey: `ambassador-application:${application.id}`,
    });
    return application;
  }

  async getDashboard(userId: string, now = new Date()) {
    const profile = await this.requireProfile(userId);
    // حساب ما استحقّ قبل القراءة: السفير لا ينتظر دورة المؤقّت ليرى رصيده.
    await this.finalizeSettledPeriods(now).catch((error: unknown) =>
      this.logger.error(`احتساب العمولات عند القراءة: ${String(error)}`),
    );
    const config = await this.programConfig();
    const currentPeriod = riyadhPeriod(now);
    const previousPeriod = riyadhPeriod(
      new Date(periodBounds(currentPeriod).start.getTime() - 1),
    );
    const [currentCount, previousCount, earnings, payouts, totals, legacy] =
      await Promise.all([
        this.countActiveSales(profile.id, currentPeriod),
        this.countActiveSales(profile.id, previousPeriod),
        this.prisma.ambassadorEarning.findMany({
          where: { ambassadorId: profile.id },
          select: { amount: true, period: true },
        }),
        this.prisma.ambassadorPayout.findMany({
          where: { ambassadorId: profile.id },
          select: { amount: true, status: true },
        }),
        this.prisma.ambassadorSale.groupBy({
          by: ['status'],
          where: { ambassadorId: profile.id },
          _count: { _all: true },
        }),
        this.prisma.referral.count({ where: { ambassadorId: profile.id } }),
      ]);
    const earned = earnings.reduce((sum, row) => sum + money(row.amount), 0);
    const payoutRows = payouts.map((p) => ({
      amount: money(p.amount),
      status: p.status,
    }));
    const paid = payoutRows
      .filter((p) => p.status === 'PAID')
      .reduce((sum, p) => sum + p.amount, 0);
    const inFlight = payoutRows
      .filter((p) => p.status === 'PENDING' || p.status === 'PROCESSING')
      .reduce((sum, p) => sum + p.amount, 0);
    const previousSettled = isPeriodSettled(
      previousPeriod,
      config.refundWindowDays,
      now,
    );
    const reached = tierFor(currentCount, config.tiers);
    const upcoming = nextTier(currentCount, config.tiers);
    return {
      code: profile.code,
      isActive: profile.isActive,
      tiers: config.tiers,
      minPayout: config.minPayout,
      refundWindowDays: config.refundWindowDays,
      currentPeriod: {
        period: currentPeriod,
        qualifiedSales: currentCount,
        tierAmount: reached?.amount ?? 0,
        nextTier: upcoming
          ? {
              minSales: upcoming.tier.minSales,
              amount: upcoming.tier.amount,
              remaining: upcoming.remaining,
            }
          : null,
        settlesAt: periodSettlesAt(currentPeriod, config.refundWindowDays),
      },
      // الشهر الماضي ما زال داخل مهلة الاسترداد في أيامه الأولى.
      pendingPeriod: previousSettled
        ? null
        : {
            period: previousPeriod,
            qualifiedSales: previousCount,
            tierAmount: tierAmount(previousCount, config.tiers),
            settlesAt: periodSettlesAt(previousPeriod, config.refundWindowDays),
          },
      totals: {
        activeSales:
          totals.find((t) => t.status === 'ACTIVE')?._count._all ?? 0,
        voidedSales:
          totals.find((t) => t.status === 'VOIDED')?._count._all ?? 0,
        legacyReferrals: legacy,
      },
      balance: {
        earned: money(earned),
        paid: money(paid),
        inFlight: money(inFlight),
        available: availableBalance(earned, payoutRows),
      },
      bank: {
        accountName: profile.payoutAccountName,
        bankName: profile.payoutBankName,
        iban: maskIban(profile.payoutIban),
        complete: Boolean(
          profile.payoutAccountName &&
          profile.payoutBankName &&
          profile.payoutIban &&
          normalizeSaudiIban(profile.payoutIban),
        ),
      },
    };
  }

  /** عمليات الشراء عبر رابط السفير، الأحدث أولاً، بلا هوية المشتري. */
  async listSales(userId: string) {
    const profile = await this.requireProfile(userId);
    const sales = await this.prisma.ambassadorSale.findMany({
      where: { ambassadorId: profile.id },
      orderBy: { paidAt: 'desc' },
      take: 200,
      include: {
        payment: { select: { user: { select: { fullName: true } } } },
      },
    });
    const titles = await this.courseTitles(sales.map((s) => s.courseId));
    return sales.map((sale) => ({
      id: sale.id,
      period: riyadhPeriod(sale.paidAt),
      paidAt: sale.paidAt,
      status: sale.status,
      courseTitle: sale.courseId ? (titles.get(sale.courseId) ?? null) : null,
      buyer: maskBuyerName(sale.payment.user?.fullName),
    }));
  }

  async listEarnings(userId: string) {
    const profile = await this.requireProfile(userId);
    return this.prisma.ambassadorEarning.findMany({
      where: { ambassadorId: profile.id },
      orderBy: { period: 'desc' },
    });
  }

  /** الإحالات القديمة (اشتراكات) — تبقى للتاريخ المالي. */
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
    return this.prisma.ambassadorPayout
      .findMany({
        where: { ambassadorId: profile.id },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          amount: true,
          currency: true,
          status: true,
          reference: true,
          note: true,
          iban: true,
          paidAt: true,
          createdAt: true,
        },
      })
      .then((rows) =>
        rows.map((row) => ({ ...row, iban: maskIban(row.iban) })),
      );
  }

  async updateBankDetails(userId: string, input: BankDetailsInput) {
    const profile = await this.requireProfile(userId);
    const iban = normalizeSaudiIban(input.iban);
    if (!iban) {
      throw new BadRequestException(
        'رقم الآيبان السعودي غير صحيح — تحقق من الرقم ورقم التحقق البنكي',
      );
    }
    await this.withAmbassadorLock(profile.id, async (tx) => {
      const updated = await tx.ambassadorProfile.updateMany({
        where: { ...ACTIVE_MEMBERSHIP, id: profile.id },
        data: {
          payoutAccountName: input.accountName.trim(),
          payoutBankName: input.bankName.trim(),
          payoutIban: iban,
        },
      });
      if (!updated.count) throw new ForbiddenException('حساب السفير موقوف أو غير معتمد');
    });
    return { saved: true, iban: maskIban(iban) };
  }

  /**
   * طلب صرف الرصيد المتاح كاملاً. قفل استشاري على السفير يمنع طلبين
   * متزامنين من حجز الرصيد نفسه مرتين.
   */
  async requestPayout(userId: string) {
    const profile = await this.requireProfile(userId);
    if (!profile.isActive) throw new ForbiddenException('حساب السفير موقوف');
    if (
      !profile.payoutIban ||
      !profile.payoutAccountName ||
      !profile.payoutBankName
    ) {
      throw new BadRequestException('أضف بيانات حسابك البنكي أولاً');
    }
    await this.finalizeSettledPeriods();
    const { minPayout } = await this.programConfig();
    const payout = await this.withAmbassadorLock(profile.id, async (tx) => {
      // Re-read the bank destination and active state after taking the lock.
      const current = await tx.ambassadorProfile.findFirst({
        where: {
          ...ADMITTED_PROFILE,
          id: profile.id,
          isActive: true,
          deletedAt: null,
        },
      });
      if (!current)
        throw new ForbiddenException('حساب السفير موقوف أو غير معتمد');
      if (
        !current.payoutAccountName ||
        !current.payoutBankName ||
        !current.payoutIban ||
        !normalizeSaudiIban(current.payoutIban)
      ) {
        throw new BadRequestException('أضف بيانات حساب بنكي صحيحة أولاً');
      }
      const open = await tx.ambassadorPayout.count({
        where: {
          ambassadorId: profile.id,
          status: { in: ['PENDING', 'PROCESSING'] },
        },
      });
      if (open) throw new ConflictException('لديك طلب صرف قيد المعالجة');
      const available = await this.spendableBalance(tx, profile.id);
      if (available < minPayout || available <= 0) {
        throw new BadRequestException(
          `أقل مبلغ للصرف ${minPayout} ر.س — رصيدك المتاح ${available} ر.س`,
        );
      }
      return tx.ambassadorPayout.create({
        data: {
          ambassadorId: profile.id,
          amount: available,
          status: 'PENDING',
          accountName: current.payoutAccountName,
          bankName: current.payoutBankName,
          iban: current.payoutIban,
        },
      });
    });
    await this.notifications.notifyAdmins({
      type: 'COMMISSION',
      title: 'طلب صرف عمولة سفير',
      message: `طلب صرف بمبلغ ${money(payout.amount)} ر.س بانتظار التحويل.`,
      data: { payoutId: payout.id },
      dedupeKey: `ambassador-payout:${payout.id}`,
    });
    return payout;
  }

  // ───────────────────────────── الأدمن ─────────────────────────────

  /**
   * الطلبات للأدمن مع حالة حساب كل بريد: هل له حساب (وبأي دور)، فيعرف الأدمن
   * قبل القبول أن حساباً سيُنشأ أو سيُربط.
   */
  async listApplications(status?: string) {
    const valid = ['PENDING', 'APPROVED', 'REJECTED'];
    const rows = await this.prisma.ambassadorApplication.findMany({
      where: status && valid.includes(status) ? { status: status as 'PENDING' } : {},
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    const emails = [...new Set(rows.map((r) => r.email))];
    const accounts = emails.length
      ? await this.prisma.user.findMany({
          where: { email: { in: emails, mode: 'insensitive' }, deletedAt: null },
          select: { email: true, role: true, status: true },
        })
      : [];
    const byEmail = new Map(accounts.map((a) => [a.email.toLowerCase(), a]));
    return rows.map((row) => {
      const account = byEmail.get(row.email);
      return {
        ...row,
        user: account
          ? { email: account.email, role: account.role, status: account.status, fullName: row.fullName }
          : null,
      };
    });
  }

  async triageApplication(id: string, input: TriageInput, adminId: string) {
    const exists = await this.prisma.ambassadorApplication.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!exists) throw new NotFoundException('الطلب غير موجود');
    return this.prisma.ambassadorApplication.update({
      where: { id },
      data: {
        ...(input.shortlisted === undefined ? {} : { shortlisted: input.shortlisted }),
        ...(input.rating === undefined ? {} : { rating: input.rating }),
        ...(input.internalNote === undefined ? {} : { internalNote: input.internalNote?.trim() || null }),
        triagedById: adminId,
        triagedAt: new Date(),
      },
    });
  }

  /**
   * القرار. القبول يربط الطلب بحساب بريده إن وُجد — **دون تغيير دوره** —
   * أو يُنشئ حساب طالب بلا كلمة مرور ويُرسل رابط تعيينها، على نمط طلبات
   * المرشدين. والاعتذار يحتاج سبباً يصل المتقدّم بالبريد.
   */
  async reviewApplication(
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    note: string | undefined,
    adminId: string,
  ) {
    if (decision === 'REJECTED' && !note?.trim()) {
      throw new BadRequestException('اكتب سبب الاعتذار ليصل إلى المتقدّم');
    }
    const code = decision === 'APPROVED' ? await this.generateCode() : null;
    // كود الخصم الشخصي وسياسته يُجهَّزان قبل المعاملة: تصادم فريد داخلها يُسقطها.
    const perk =
      decision === 'APPROVED' && this.discounts
        ? { code: await this.discounts.freshCode(), policy: await this.discounts.policy() }
        : null;
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "ambassador_applications" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const application = await tx.ambassadorApplication.findUnique({ where: { id } });
      if (!application) throw new NotFoundException('الطلب غير موجود');
      if (application.status !== 'PENDING') {
        throw new BadRequestException('رُوجع هذا الطلب مسبقاً');
      }
      let userId = application.userId;
      let createdAccount = false;
      if (code) {
        const existing = userId
          ? await tx.user.findUnique({
              where: { id: userId },
              select: { id: true, role: true, status: true, deletedAt: true },
            })
          : await tx.user.findFirst({
              where: { email: { equals: application.email, mode: 'insensitive' } },
              select: { id: true, role: true, status: true, deletedAt: true },
            });
        if (existing) {
          if (existing.deletedAt || existing.status !== 'ACTIVE') {
            throw new ConflictException('حساب هذا البريد غير نشط — لا يمكن قبوله سفيراً.');
          }
          if (!AMBASSADOR_ELIGIBLE_ROLES.includes(existing.role)) {
            throw new ConflictException('دور هذا الحساب غير مؤهل لبرنامج السفراء.');
          }
          // قفل السفير نفسه الذي يأخذه التقديم والصرف والتسوية.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(1292, hashtext(${existing.id}))`;
          userId = existing.id;
        } else {
          const user = await tx.user.create({
            data: {
              email: application.email,
              fullName: application.fullName,
              phone: application.phone,
              role: ROLES.STUDENT,
              status: 'ACTIVE',
              emailVerifiedAt: new Date(),
              wallet: { create: {} },
            },
            select: { id: true },
          });
          userId = user.id;
          createdAccount = true;
        }
        await tx.ambassadorProfile.upsert({
          where: { userId },
          update: { isActive: true, deletedAt: null },
          create: { userId, code },
        });
        // هدية السفير: كوده الشخصي يصدر مع العضوية في المعاملة نفسها — إما
        // سفير بكوده أو لا شيء. من أُعيد قبوله يحتفظ بكوده السابق.
        if (perk && this.discounts) {
          await this.discounts.issueInTransaction(tx, {
            userId,
            code: perk.code,
            policy: perk.policy,
            actorId: adminId,
          });
        }
      }
      const reviewed = await tx.ambassadorApplication.update({
        where: { id },
        data: {
          status: decision,
          userId,
          reviewNote: note?.trim() || null,
          reviewedById: adminId,
          reviewedAt: new Date(),
        },
      });
      return { application, reviewed, userId, createdAccount };
    });

    const { application, userId, createdAccount } = result;
    if (userId) {
      await this.notifications.create({
        userId,
        type: 'SYSTEM',
        title:
          decision === 'APPROVED'
            ? 'مرحباً بك سفيراً لإترا 🎉'
            : 'بخصوص طلب الانضمام لبرنامج السفراء',
        message:
          decision === 'APPROVED'
            ? 'قُبل طلبك. رابطك الخاص وهديتك (كود خصمك الشخصي) جاهزان في لوحة السفير، ومجتمع السفراء بانتظارك.'
            : `نعتذر عن قبول الطلب حالياً: ${note!.trim()}`,
        data: { applicationId: id },
        dedupeKey: `ambassador-application:${id}:${decision}`,
      });
    }
    await this.safeSend(async () => {
      if (!this.mail) return;
      if (decision === 'REJECTED') {
        await this.mail.send(
          ambassadorApplicationRejectedEmail({
            to: application.email,
            fullName: application.fullName,
            reviewNote: note,
          }),
        );
        return;
      }
      let setPasswordUrl: string | undefined;
      if (createdAccount && this.auth) {
        const issued = await this.auth.requestPasswordReset(application.email, false);
        if (issued) setPasswordUrl = this.auth.passwordResetUrl(issued.token);
      }
      await this.mail.send(
        ambassadorApplicationApprovedEmail({
          to: application.email,
          fullName: application.fullName,
          setPasswordUrl,
          dashboardUrl: `${webOrigin()}/student/ambassador`,
        }),
      );
    });
    return result.reviewed;
  }

  /** البريد لا يُسقط القرار: الحساب والملف أُنشئا، والإشعار داخل المنصة وصل. */
  private async safeSend(action: () => Promise<unknown>) {
    try {
      await action();
    } catch (error) {
      this.logger.warn(`تعذّر إرسال بريد طلب السفير: ${String(error)}`);
    }
  }

  /** السفراء مع أرقامهم — للأدمن. */
  async adminOverview(now = new Date()) {
    await this.finalizeSettledPeriods(now).catch(() => undefined);
    const period = riyadhPeriod(now);
    const { start, end } = periodBounds(period);
    const profiles = await this.prisma.ambassadorProfile.findMany({
      where: { ...ADMITTED_PROFILE, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        user: {
          select: {
            fullName: true,
            email: true,
            role: true,
            ambassadorApplications: {
              where: { status: 'APPROVED' },
              orderBy: { reviewedAt: 'desc' },
              take: 1,
              select: { reviewedAt: true },
            },
          },
        },
      },
    });
    const ids = profiles.map((p) => p.id);
    const [monthSales, allSales, earnings, payouts] = await Promise.all([
      this.prisma.ambassadorSale.groupBy({
        by: ['ambassadorId'],
        where: {
          ambassadorId: { in: ids },
          status: 'ACTIVE',
          paidAt: { gte: start, lt: end },
        },
        _count: { _all: true },
      }),
      this.prisma.ambassadorSale.groupBy({
        by: ['ambassadorId'],
        where: { ambassadorId: { in: ids }, status: 'ACTIVE' },
        _count: { _all: true },
      }),
      this.prisma.ambassadorEarning.groupBy({
        by: ['ambassadorId'],
        where: { ambassadorId: { in: ids } },
        _sum: { amount: true },
      }),
      this.prisma.ambassadorPayout.findMany({
        where: { ambassadorId: { in: ids } },
        select: { ambassadorId: true, amount: true, status: true },
      }),
    ]);
    const { tiers } = await this.programConfig();
    return profiles.map((profile) => {
      const mine = payouts
        .filter((p) => p.ambassadorId === profile.id)
        .map((p) => ({ amount: money(p.amount), status: p.status }));
      const earned = money(
        earnings.find((e) => e.ambassadorId === profile.id)?._sum.amount,
      );
      const month =
        monthSales.find((s) => s.ambassadorId === profile.id)?._count._all ?? 0;
      return {
        id: profile.id,
        userId: profile.userId,
        code: profile.code,
        isActive: profile.isActive,
        createdAt: profile.createdAt,
        user: {
          fullName: profile.user.fullName,
          email: profile.user.email,
          role: profile.user.role,
        },
        membershipSource: profile.user.ambassadorApplications.length
          ? 'APPLICATION'
          : 'ADMIN_ROLE',
        approvedAt: profile.user.ambassadorApplications[0]?.reviewedAt ?? null,
        monthSales: month,
        monthTierAmount: tierAmount(month, tiers),
        totalSales:
          allSales.find((s) => s.ambassadorId === profile.id)?._count._all ?? 0,
        earned,
        paid: money(
          mine
            .filter((p) => p.status === 'PAID')
            .reduce((s, p) => s + p.amount, 0),
        ),
        available: availableBalance(earned, mine),
        bankComplete: Boolean(
          profile.payoutAccountName &&
          profile.payoutBankName &&
          profile.payoutIban &&
          normalizeSaudiIban(profile.payoutIban),
        ),
      };
    });
  }

  /**
   * إيقاف العضوية أو إعادتها. الإيقاف يأخذ أثره فوراً بلا خطوات أخرى، لأن كل
   * ميزة تقرأ حالة العضوية عند الطلب: روابط الإحالة تتوقف عن النسبة، والمجموعة
   * تُغلق قراءةً وكتابةً، وكود الخصم الشخصي يُرفض عند الدفع. يبقى للموقوف سجله
   * المالي والتواصل الخاص مع الإدارة. والسجلات التاريخية لا تُمسّ.
   */
  async setProfileActive(
    id: string,
    isActive: boolean,
    actorId?: string,
    reason?: string,
  ) {
    const { row, changed, userId } = await this.withAmbassadorLock(id, async (tx) => {
      const profile = await tx.ambassadorProfile.findUnique({
        where: { id, deletedAt: null },
        select: { id: true, userId: true, isActive: true },
      });
      if (!profile) throw new NotFoundException('السفير غير موجود');
      const changed = profile.isActive !== isActive;
      if (!changed) return { row: { id, isActive }, changed, userId: profile.userId };
      const row = await tx.ambassadorProfile.update({
        where: { id },
        data: { isActive },
        select: { id: true, isActive: true },
      });
      if (this.audit) {
        await this.audit.record(
          {
            action: isActive
              ? AMBASSADOR_AUDIT.MEMBERSHIP_REACTIVATED
              : AMBASSADOR_AUDIT.MEMBERSHIP_SUSPENDED,
            actorId: actorId ?? null,
            targetUserId: profile.userId,
            entityType: 'profile',
            entityId: id,
            metadata: reason?.trim() ? { reason: reason.trim() } : undefined,
          },
          tx,
        );
      }
      return { row, changed, userId: profile.userId };
    });
    if (changed) {
      await this.notifications.create({
        userId,
        type: 'SYSTEM',
        title: isActive
          ? 'أُعيد تفعيل عضويتك في برنامج السفراء'
          : 'أُوقفت عضويتك في برنامج السفراء مؤقتاً',
        message: isActive
          ? 'عادت مزايا السفير كاملة: رابطك، مجتمع السفراء، وخصمك الشخصي.'
          : 'توقّف احتساب المشتريات الجديدة عبر رابطك ومجتمع السفراء وخصمك الشخصي. يبقى سجلّك المالي، وتستطيع مراسلة الإدارة من لوحة السفير.',
        data: { profileId: id },
      });
      // مع إعادة التفعيل يُضمن كود الخصم لمن انضم قبل هذه الميزة.
      if (isActive && this.discounts) {
        await this.discounts
          .ensureForActiveMember(userId, actorId ?? null)
          .catch((error: unknown) =>
            this.logger.error(`كود خصم السفير عند إعادة التفعيل: ${String(error)}`),
          );
      }
    }
    return row;
  }

  async listSalesForAdmin() {
    const sales = await this.prisma.ambassadorSale.findMany({
      orderBy: { paidAt: 'desc' },
      take: 300,
      include: {
        ambassador: {
          select: { code: true, user: { select: { fullName: true } } },
        },
        payment: {
          select: { user: { select: { fullName: true, email: true } } },
        },
      },
    });
    const titles = await this.courseTitles(sales.map((s) => s.courseId));
    return sales.map((sale) => ({
      id: sale.id,
      paymentId: sale.paymentId,
      period: riyadhPeriod(sale.paidAt),
      paidAt: sale.paidAt,
      amount: money(sale.amount),
      status: sale.status,
      courseTitle: sale.courseId ? (titles.get(sale.courseId) ?? null) : null,
      ambassador: sale.ambassador,
      buyer: sale.payment.user,
    }));
  }

  /** إحالات الاشتراكات القديمة — للأدمن وحده. */
  listReferralsForAdmin() {
    return this.prisma.referral.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        ambassador: {
          select: {
            id: true,
            code: true,
            user: { select: { fullName: true, email: true } },
          },
        },
        subscription: {
          select: {
            plan: true,
            status: true,
            user: { select: { fullName: true, email: true } },
          },
        },
      },
    });
  }

  /** ملفّات السفراء للأدمن — محدودة بـ٢٠٠ كأخواتها. */
  listProfilesForAdmin() {
    return this.prisma.ambassadorProfile.findMany({
      where: { ...ADMITTED_PROFILE, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 200,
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

  /** طلب صرف إداري من الرصيد المستحق؛ لا يُنشئ استحقاقاً خارج دفتر العمولات. */
  async createPayout(params: {
    ambassadorId: string;
    amount: number;
    reference?: string;
  }) {
    await this.finalizeSettledPeriods();
    return this.withAmbassadorLock(params.ambassadorId, async (tx) => {
      const profile = await tx.ambassadorProfile.findFirst({
        where: {
          ...ADMITTED_PROFILE,
          id: params.ambassadorId,
          deletedAt: null,
          isActive: true,
        },
      });
      if (!profile)
        throw new NotFoundException('السفير غير موجود أو غير معتمد');
      const open = await tx.ambassadorPayout.count({
        where: {
          ambassadorId: profile.id,
          status: { in: ['PENDING', 'PROCESSING'] },
        },
      });
      if (open) throw new ConflictException('لدى السفير طلب صرف قيد المعالجة');
      const amount = money(params.amount);
      if (
        amount <= 0 ||
        amount !== params.amount ||
        amount > (await this.spendableBalance(tx, profile.id))
      ) {
        throw new BadRequestException(
          'مبلغ الصرف يتجاوز الرصيد المستحق أو غير صالح',
        );
      }
      if (
        !profile.payoutAccountName ||
        !profile.payoutBankName ||
        !profile.payoutIban ||
        !normalizeSaudiIban(profile.payoutIban)
      ) {
        throw new BadRequestException(
          'بيانات الحساب البنكي غير مكتملة أو غير صحيحة',
        );
      }
      return tx.ambassadorPayout.create({
        data: {
          ambassadorId: params.ambassadorId,
          amount,
          reference: params.reference,
          status: 'PENDING',
          accountName: profile.payoutAccountName,
          bankName: profile.payoutBankName,
          iban: profile.payoutIban,
        },
      });
    });
  }

  /** كل طلبات الصرف للأدمن، الأحدث أولاً، مع اسم السفير ووجهة التحويل. */
  listPayoutsForAdmin() {
    return this.prisma.ambassadorPayout.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        ambassador: {
          select: {
            id: true,
            code: true,
            user: { select: { fullName: true, email: true } },
          },
        },
      },
    });
  }

  /**
   * تغيير حالة طلب صرف. PAID نهائية ولا تتمّ بلا مرجع تحويل؛ والرفض يحتاج
   * سبباً يصل السفير، ويعيد المبلغ إلى رصيده تلقائياً.
   */
  async updatePayoutStatus(
    payoutId: string,
    status: Extract<PayoutStatus, 'PROCESSING' | 'PAID' | 'FAILED'>,
    extra: { reference?: string; note?: string } = {},
  ) {
    const identity = await this.prisma.ambassadorPayout.findUnique({
      where: { id: payoutId },
      select: { ambassadorId: true },
    });
    if (!identity) throw new NotFoundException('طلب الصرف غير موجود');
    await this.finalizeSettledPeriods();
    const { payout, updated } = await this.withAmbassadorLock(
      identity.ambassadorId,
      async (tx) => {
        const payout = await tx.ambassadorPayout.findUnique({
          where: { id: payoutId },
          include: { ambassador: { select: { userId: true } } },
        });
        if (!payout) throw new NotFoundException('طلب الصرف غير موجود');
        if (payout.status === 'PAID')
          throw new BadRequestException('الطلب مدفوع مسبقاً ولا يُعدَّل');
        if (payout.status === 'FAILED')
          throw new BadRequestException(
            'الطلب مرفوض ولا يُعاد فتحه — يطلب السفير صرفاً جديداً',
          );
        if (payout.status === status)
          throw new ConflictException('الطلب في هذه الحالة بالفعل');
        const reference = extra.reference?.trim() || payout.reference;
        if (status === 'PAID' && !reference)
          throw new BadRequestException('أدخل مرجع التحويل البنكي');
        if (status === 'FAILED' && !extra.note?.trim())
          throw new BadRequestException('اكتب سبب رفض الطلب');
        if (status !== 'FAILED') {
          if (
            !payout.accountName ||
            !payout.bankName ||
            !payout.iban ||
            !normalizeSaudiIban(payout.iban)
          ) {
            throw new BadRequestException(
              'وجهة التحويل غير مكتملة أو غير صحيحة؛ ارفض الطلب وأعد إنشاؤه ببيانات صحيحة',
            );
          }
          if (
            money(payout.amount) >
            (await this.spendableBalance(tx, payout.ambassadorId, payout.id))
          ) {
            throw new ConflictException(
              'انخفض الرصيد المستحق بعد الاسترداد؛ ارفض الطلب ليُنشأ طلب بالمبلغ الصحيح',
            );
          }
        }
        const updated = await tx.ambassadorPayout.update({
          where: { id: payoutId },
          data: {
            status,
            reference,
            note: extra.note?.trim() || payout.note,
            paidAt: status === 'PAID' ? new Date() : null,
          },
        });
        return { payout, updated };
      },
    );

    await this.notifications.create({
      userId: payout.ambassador.userId,
      type: 'COMMISSION',
      title: PAYOUT_NOTICE[status].title,
      message: `${PAYOUT_NOTICE[status].message} (${Number(payout.amount)} ${payout.currency})${
        status === 'FAILED' ? ` — ${extra.note!.trim()}` : ''
      }`,
      data: { payoutId },
      dedupeKey: `ambassador-payout:${payoutId}:${status}`,
    });

    return updated;
  }

  // ───────────────────────────── مساعدات ─────────────────────────────

  private async courseTitles(ids: Array<string | null>) {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (!unique.length) return new Map<string, string>();
    const rows = await this.prisma.course.findMany({
      where: { id: { in: unique } },
      select: { id: true, title: true },
    });
    return new Map(rows.map((row) => [row.id, row.title]));
  }

  private withAmbassadorLock<T>(
    ambassadorId: string,
    run: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(1291, hashtext(${ambassadorId}))`;
        return run(tx);
      },
      { maxWait: 10_000, timeout: 15_000 },
    );
  }

  /** Old releases retained only the reached amount. Preserve that known tier
   * when establishing a legacy snapshot; unavailable historical tiers use the
   * current configuration. New earnings always retain the complete snapshot. */
  private earningTiers(
    existing: AmbassadorEarning | null,
    tiers: AmbassadorTier[],
  ): AmbassadorTier[] {
    if (existing?.tiersSnapshot) {
      return existing.tiersSnapshot as unknown as AmbassadorTier[];
    }
    const snapshot = normalizeTiers(tiers).map((tier) => ({ ...tier }));
    if (!existing) return snapshot;
    const earned = money(existing.amount);
    const reached = tierFor(existing.qualifiedSales, snapshot);
    if (earned === 0) {
      return snapshot.filter((tier) => tier.minSales > existing.qualifiedSales);
    }
    if (reached) reached.amount = earned;
    else if (existing.qualifiedSales > 0)
      snapshot.unshift({ minSales: existing.qualifiedSales, amount: earned });
    return snapshot;
  }

  private async reconcilePeriod(
    tx: Prisma.TransactionClient,
    ambassadorId: string,
    period: string,
    tiers: AmbassadorTier[],
    now = new Date(),
  ): Promise<{ earning: AmbassadorEarning; created: boolean } | null> {
    const existing = await tx.ambassadorEarning.findUnique({
      where: { ambassadorId_period: { ambassadorId, period } },
    });
    if (!existing && !isPeriodSettled(period, REFUND_WINDOW_DAYS, now))
      return null;
    const { start, end } = periodBounds(period);
    const count = await tx.ambassadorSale.count({
      where: {
        ambassadorId,
        status: 'ACTIVE',
        payment: { status: 'PAID' },
        paidAt: { gte: start, lt: end },
      },
    });
    const snapshot = this.earningTiers(existing, tiers);
    const amount = tierAmount(count, snapshot);
    if (
      existing &&
      existing.tiersSnapshot &&
      existing.qualifiedSales === count &&
      money(existing.amount) === amount
    ) {
      return { earning: existing, created: false };
    }
    const data = { qualifiedSales: count, amount, tiersSnapshot: snapshot };
    const earning = existing
      ? await tx.ambassadorEarning.update({ where: { id: existing.id }, data })
      : await tx.ambassadorEarning.create({
          data: { ambassadorId, period, ...data },
        });
    return { earning, created: !existing };
  }

  private async spendableBalance(
    tx: Prisma.TransactionClient,
    ambassadorId: string,
    excludingPayout?: string,
  ) {
    const [earnings, payouts] = await Promise.all([
      tx.ambassadorEarning.findMany({
        where: { ambassadorId },
        select: { amount: true },
      }),
      tx.ambassadorPayout.findMany({
        where: {
          ambassadorId,
          ...(excludingPayout ? { id: { not: excludingPayout } } : {}),
        },
        select: { amount: true, status: true },
      }),
    ]);
    return availableBalance(
      earnings.reduce((sum, row) => sum + money(row.amount), 0),
      payouts.map((p) => ({ amount: money(p.amount), status: p.status })),
    );
  }

  private async generateCode(): Promise<string> {
    for (let i = 0; i < 5; i++) {
      const code = `ETRA${randomBytes(3).toString('hex').toUpperCase()}`;
      const exists = await this.prisma.ambassadorProfile.findUnique({
        where: { code },
      });
      if (!exists) return code;
    }
    return `ETRA${Date.now().toString(36).toUpperCase()}`;
  }

  private async requireProfile(userId: string): Promise<AmbassadorProfile> {
    const profile = await this.prisma.ambassadorProfile.findFirst({
      where: { ...ADMITTED_PROFILE, userId },
    });
    if (!profile || profile.deletedAt) {
      throw new ForbiddenException('لا تملك ملف سفير');
    }
    return profile;
  }

  /**
   * يسجّل إحالة لاشتراك جديد بعمولة ثابتة = commissionPerSubscription.
   * يُستدعى من PaymentsService عند نجاح اشتراك بكود سفير (بيع الاشتراك
   * موقوف اليوم، فيبقى للتاريخ).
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
}
