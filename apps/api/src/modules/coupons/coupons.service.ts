import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { Coupon, Payment, Prisma } from '@prisma/client';
import type {
  CreateCouponInput,
  ListCouponsQuery,
  PreviewCouponInput,
  PreviewDraftCouponInput,
  UpdateCouponInput,
} from '@etra/validators';
import { PrismaService } from '../../database/prisma/prisma.service';
import { PricingService } from '../settings/pricing.service';
import { SettingsService } from '../settings/settings.service';
import { ACTIVE_MEMBERSHIP } from '../ambassadors/ambassador-membership';
import { PERSONAL_DISCOUNT_REJECTIONS } from '../ambassadors/ambassador-discount';
import {
  COUPON_REJECTION_MESSAGES,
  computeDiscount,
  computePersonalDiscount,
  findRejection,
  type DiscountableCoupon,
  type PurchaseContext,
} from './coupon-discount';
import {
  buildBreakdown,
  finalize,
  studentCut,
} from '../payments/checkout-pricing';

/**
 * الكوبون وخصمه فقط. **لا مبلغ نهائي**: المبلغ من اختصاص
 * `checkout-pricing.finalize` وحدها، فلا يوجد رقمان نهائيان يمكن أن يفترقا.
 */
export const OPEN_CHECKOUT_HOLD_MESSAGE =
  'لديك عملية دفع سابقة بهذا الكوبون لم تُغلق بعد — أكملها من صفحة الدفع نفسها، أو أعد المحاولة بعد انتهاء صلاحيتها.';

export type ResolvedCoupon = {
  coupon: Coupon;
  discount: number;
};

@Injectable()
export class CouponsService {
  private readonly logger = new Logger(CouponsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    @Optional() private readonly settings?: SettingsService,
  ) {}

  // ─────────────────────── كوبون السفير الشخصي ───────────────────────

  private async personalPolicy(): Promise<{ enabled: boolean; combineWithStudent: boolean }> {
    const all = this.settings ? await this.settings.getAll() : null;
    return {
      enabled: all ? all['ambassadorPerks.personalDiscountEnabled'] : true,
      combineWithStudent: all
        ? all['ambassadorPerks.personalDiscountCombineWithStudent']
        : false,
    };
  }

  /**
   * سبب رفض الكوبون الشخصي لهذا المشتري، أو `null`. **الفحص هنا في الخادم
   * وعند كل مسار**: المعاينة، إنشاء الدفعة، وإعادة استعمال حجز قائم — فلا
   * قيمة يرسلها المتصفّح تمنح الخصم لغير صاحبه.
   *
   * - الكود لصاحبه وحده (`ownerUserId` من الجلسة لا من الطلب).
   * - العضوية نشطة الآن: إيقاف السفير يوقف الكود فوراً، وإعادته تعيده.
   */
  private async personalRejection(
    coupon: Coupon,
    userId: string,
    db: Prisma.TransactionClient,
  ): Promise<keyof typeof PERSONAL_DISCOUNT_REJECTIONS | null> {
    if (coupon.kind !== 'AMBASSADOR_PERSONAL') return null;
    if ((await this.personalPolicy()).enabled === false) return 'PROGRAM_DISABLED';
    if (!coupon.ownerUserId || coupon.ownerUserId !== userId) return 'NOT_OWNER';
    const member = await db.ambassadorProfile.findFirst({
      where: { AND: [ACTIVE_MEMBERSHIP, { userId }] },
      select: { id: true },
    });
    return member ? null : 'MEMBERSHIP_INACTIVE';
  }

  /** محاولة استعمال كود سفير من غير صاحبه — تُحفظ لمراجعة الإدارة. */
  private async recordUnauthorizedAttempt(coupon: Coupon, userId: string) {
    try {
      // خارج معاملة الشراء عمداً: الرفض يُلغي المعاملة، والسجل يجب أن يبقى.
      await this.prisma.ambassadorAuditEvent.create({
        data: {
          action: 'discount.unauthorized_attempt',
          actorId: userId,
          targetUserId: coupon.ownerUserId,
          entityType: 'coupon',
          entityId: coupon.id,
          metadata: { code: coupon.code },
        },
      });
    } catch (error) {
      this.logger.error(`تعذّر حفظ محاولة استعمال كود سفير: ${String(error)}`);
    }
  }

  private async discountFor(coupon: Coupon, context: PurchaseContext): Promise<number> {
    if (coupon.kind !== 'AMBASSADOR_PERSONAL') {
      return computeDiscount(toDiscountable(coupon), context.amount);
    }
    const { combineWithStudent } = await this.personalPolicy();
    return computePersonalDiscount(toDiscountable(coupon), context, combineWithStudent);
  }

  // ─────────────────────────── التطبيق على الشراء ───────────────────────────

  /**
   * معاينة الخصم قبل الدفع. يحسب سعر القائمة بنفس المصدر الذي سيستخدمه
   * إنشاء الدفعة، فما يراه العميل هنا هو ما سيُخصم فعلاً.
   */
  async preview(userId: string, input: PreviewCouponInput) {
    const [listPrice, studentPct] = await Promise.all([
      input.courseId
        ? this.pricing.coursePrice(input.courseId)
        : this.pricing.planPrice(input.plan!),
      this.pricing.studentDiscountPct(userId),
    ]);

    // نفس ترتيب `PaymentsService` بالضبط: خصم الطالب أولاً ثم الكوبون على
    // الباقي. المعاينة التي تحسب على أساس آخر تَعِد العميل بسعر لا يُحاسَب به.
    const cut = studentCut(listPrice, studentPct);
    const context: PurchaseContext = input.courseId
      ? { kind: 'course', courseId: input.courseId, amount: cut.afterStudent, listAmount: cut.listPrice }
      : { kind: 'subscription', amount: cut.afterStudent, listAmount: cut.listPrice };

    const { coupon, discount } = await this.resolveForPurchase(
      input.code,
      userId,
      context,
    );
    const breakdown = finalize(cut, discount);

    return {
      code: coupon.code,
      description: coupon.description,
      type: coupon.type,
      // سعر القائمة الحقيقي لا الأساس المخفَّض — العميل يرى مِمَّ خُصم.
      originalAmount: breakdown.listPrice,
      studentDiscount: breakdown.studentDiscount,
      discount: breakdown.couponDiscount,
      finalAmount: breakdown.total,
      isFullyCovered: breakdown.total === 0,
    };
  }

  /**
   * يتحقق من الكوبون ويحسب الخصم لعملية شراء بعينها.
   * يرمي BadRequest برسالة عربية واضحة إن رُفض — الواجهة تعرضها كما هي.
   */
  async resolveForPurchase(
    code: string,
    userId: string,
    context: PurchaseContext,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<ResolvedCoupon> {
    const coupon = await db.coupon.findUnique({
      where: { code: code.trim().toUpperCase() },
    });
    if (!coupon) throw new NotFoundException('رمز الكوبون غير صحيح');

    const personal = await this.personalRejection(coupon, userId, db);
    if (personal) {
      if (personal === 'NOT_OWNER') await this.recordUnauthorizedAttempt(coupon, userId);
      throw new BadRequestException(PERSONAL_DISCOUNT_REJECTIONS[personal]);
    }

    // A checkout remains a reservation while its provider link can be paid.
    // PAID without a redemption also holds quota during settlement retries.
    // `checkoutClosedAt` is set only after the provider confirmed the link
    // stopped accepting payments AND the late-settlement grace elapsed
    // (PaymentsService.expireStaleCheckouts) — the one way a hold ends early.
    const pendingHold = {
      couponId: coupon.id,
      checkoutClosedAt: null,
      OR: [
        { status: 'PENDING' as const },
        { status: 'PAID' as const, redemption: { is: null } },
        // A failed attempt does not disable a reusable StreamPay link; an
        // uncertain checkout request can also have succeeded at the provider.
        {
          status: 'FAILED' as const,
          provider: 'STREAMPAY' as const,
          moyasarPaymentId: { not: null },
        },
        {
          status: 'FAILED' as const,
          metadata: { path: ['couponHoldActive'], equals: true },
        },
      ],
    };
    const [redemptions, userHolds, allHolds] = await Promise.all([
      db.couponRedemption.count({
        where: { couponId: coupon.id, userId },
      }),
      db.payment.count({ where: { ...pendingHold, userId } }),
      db.payment.count({ where: pendingHold }),
    ]);

    // الحصة المتبقّية تُحسب على المستهلَك + المحجوز، فلا يتجاوز أحد الحدّ
    // بفتح عدة عمليات دفع متوازية بنفس الكوبون قبل أن يُسجَّل أي استهلاك.
    const rejection = findRejection(
      {
        ...toDiscountable(coupon),
        redemptionCount: coupon.redemptionCount + allHolds,
      },
      context,
      redemptions + userHolds,
    );
    if (rejection === 'USER_LIMIT' && redemptions < coupon.maxPerUser) {
      // The limit is reached by the buyer's own unfinished checkout, not by a
      // completed purchase. Saying «used» here sent buyers to support.
      throw new BadRequestException(OPEN_CHECKOUT_HOLD_MESSAGE);
    }
    if (rejection) {
      throw new BadRequestException(COUPON_REJECTION_MESSAGES[rejection]);
    }

    // `computeDiscount` لا `applyDiscount`: هذه الدالة مسؤولة عن **خصم
    // الكوبون** لا عن المبلغ المستحق. إرجاع مبلغ نهائي من هنا كان يعني رقمين
    // نهائيين — واحداً هنا وآخر في `finalize` — ومن يقرأ الخطأ منهما يعرض
    // للعميل سعراً لا يُحاسَب به.
    const discount = await this.discountFor(coupon, context);
    return { coupon, discount };
  }

  /** Serialize quota validation and pending-payment creation across processes.
   * Keep the callback to database writes; provider calls belong after commit.
   * Locking the coupon row also coordinates with redemption's counter update.
   */
  reserveForPurchase<T>(
    code: string,
    userId: string,
    context: PurchaseContext,
    create: (
      resolved: ResolvedCoupon,
      tx: Prisma.TransactionClient,
    ) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) =>
      create(await this.reserveInTransaction(tx, code, userId, context), tx),
    );
  }

  /**
   * Quota check under the coupon row lock, inside the caller's transaction.
   * The caller must create the reserving payment in that same transaction.
   */
  async reserveInTransaction(
    tx: Prisma.TransactionClient,
    code: string,
    userId: string,
    context: PurchaseContext,
  ): Promise<ResolvedCoupon> {
    const normalizedCode = code.trim().toUpperCase();
    await tx.$queryRaw`SELECT "id" FROM "coupons" WHERE "code" = ${normalizedCode} FOR UPDATE`;
    return this.resolveForPurchase(normalizedCode, userId, context, tx);
  }

  /**
   * The discount an EXISTING reservation of `couponId` would still carry, or
   * `null` when the coupon changed, lapsed or no longer applies. Quota is not
   * re-checked: the reservation already holds its slot.
   */
  async discountForExistingReservation(
    code: string | undefined,
    couponId: string | null,
    context: PurchaseContext,
    db: Prisma.TransactionClient = this.prisma,
    userId?: string,
  ): Promise<number | null> {
    if (!code) return couponId === null ? 0 : null;
    const coupon = await db.coupon.findUnique({
      where: { code: code.trim().toUpperCase() },
    });
    if (!coupon || coupon.id !== couponId) return null;
    return this.reservedDiscount(coupon, context, db, userId);
  }

  /** Existing personal links keep their quoted terms only while still eligible. */
  async canResumePersonalDiscount(payment: Pick<Payment, 'couponId' | 'courseId' | 'userId' | 'originalAmount' | 'studentDiscountAmount' | 'discountAmount'>): Promise<boolean> {
    if (!payment.couponId) return true;
    const coupon = await this.prisma.coupon.findUnique({ where: { id: payment.couponId } });
    if (coupon?.kind !== 'AMBASSADOR_PERSONAL') return true;
    if (!payment.courseId || payment.originalAmount === null || payment.discountAmount === null) return false;
    const listAmount = Number(payment.originalAmount);
    const discount = await this.reservedDiscount(coupon, {
      kind: 'course', courseId: payment.courseId, listAmount,
      amount: listAmount - Number(payment.studentDiscountAmount ?? 0),
    }, this.prisma, payment.userId);
    return discount !== null && Math.abs(discount - Number(payment.discountAmount)) < 0.005;
  }

  private async reservedDiscount(coupon: Coupon, context: PurchaseContext, db: Prisma.TransactionClient, userId?: string) {
    // A personal ambassador code is re-checked on reuse too: a membership
    // suspended after the first attempt must not keep its discount alive.
    // Without a buyer the reservation cannot be proven to be the owner's.
    if (coupon.kind === 'AMBASSADOR_PERSONAL') {
      if (!userId || (await this.personalRejection(coupon, userId, db))) return null;
    }
    const rejection = findRejection(
      { ...toDiscountable(coupon), maxRedemptions: null, maxPerUser: Number.MAX_SAFE_INTEGER },
      context,
      0,
    );
    return rejection ? null : this.discountFor(coupon, context);
  }

  /**
   * يسجّل استهلاك الكوبون عند نجاح الدفع — لا عند إنشائه، فالسلّة المهجورة
   * يجب ألا تستنزف الحصة.
   *
   * `paymentId` فريد في الجدول، والعدّاد يزيد في نفس المعاملة، فإعادة إرسال
   * الـwebhook لا تخصم مرتين.
   */
  async recordRedemption(input: {
    couponId: string;
    userId: string;
    paymentId: string;
    discountAmount: number;
  }): Promise<{ recorded: boolean; overQuota: boolean }> {
    try {
      const [, coupon, userRedemptions] = await this.prisma.$transaction([
        this.prisma.couponRedemption.create({ data: input }),
        this.prisma.coupon.update({
          where: { id: input.couponId },
          data: { redemptionCount: { increment: 1 } },
        }),
        this.prisma.couponRedemption.count({
          where: { couponId: input.couponId, userId: input.userId },
        }),
      ]);
      this.logger.log(
        `استُهلك الكوبون ${input.couponId} في الدفعة ${input.paymentId}`,
      );
      // Reservations make this unreachable for live checkouts; only a payment
      // that settles after its reservation was released can exceed a limit.
      // It is reported to the caller, never absorbed silently.
      const overQuota =
        (coupon.maxRedemptions !== null &&
          coupon.redemptionCount > coupon.maxRedemptions) ||
        userRedemptions > coupon.maxPerUser;
      return { recorded: true, overQuota };
    } catch (error) {
      // P2002 = الدفعة مسجّلة أصلاً (إعادة إرسال webhook) — ليست حالة خطأ
      if (isUniqueViolation(error)) return { recorded: false, overQuota: false };
      throw error;
    }
  }

  // ────────────────────────────── إدارة الأدمن ──────────────────────────────

  /**
   * معاينة مسودة كوبون قبل حفظه — نفس دوال الحساب التي ستحكم الكوبون
   * الحقيقي (`findRejection` و`computeDiscount`) لا نسخة تقريبية، فما يراه
   * الأدمن هنا هو ما سيحصل للعميل بعد الحفظ بالضبط.
   *
   * بلا أي كتابة: حدود الاستهلاك تصفر للمسودة (فلا يُرفض «مستنفد» كوبوناً
   * لم يُستخدم بعد)، ونطاق «دورات بعينها» يُعايَر على أول دورة مختارة.
   */
  previewDraft(draft: PreviewDraftCouponInput) {
    const coupon: DiscountableCoupon = {
      type: draft.type,
      value: draft.value,
      maxDiscount: draft.maxDiscount ?? null,
      minAmount: draft.minAmount ?? null,
      scope: draft.scope,
      courseIds: draft.courseIds,
      maxRedemptions: null,
      maxPerUser: 1_000_000,
      redemptionCount: 0,
      startsAt: draft.startsAt ?? null,
      expiresAt: draft.expiresAt ?? null,
      isActive: draft.isActive,
    };

    const results = draft.amounts.map((amount) => {
      const context: PurchaseContext = {
        kind: 'course',
        courseId: draft.courseIds[0] ?? 'preview-draft',
        amount,
      };
      const rejection = findRejection(coupon, context, 0);
      // `buildBreakdown` لا طرح يدوي: المبلغ النهائي من وحدة الحساب الواحدة
      // نفسها التي ستحكم الكوبون بعد حفظه.
      const breakdown = buildBreakdown({
        listPrice: amount,
        studentPct: 0,
        coupon: rejection ? null : coupon,
      });
      return {
        amount,
        discount: breakdown.couponDiscount,
        final: breakdown.total,
        rejection,
      };
    });

    return { results };
  }

  async create(input: CreateCouponInput, createdById?: string): Promise<Coupon> {
    await this.assertCoursesExist(input.scope, input.courseIds);
    try {
      return await this.prisma.coupon.create({
        data: { ...input, createdById },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('يوجد كوبون بهذا الرمز مسبقاً');
      }
      throw error;
    }
  }

  async update(id: string, input: UpdateCouponInput): Promise<Coupon> {
    const current = await this.prisma.coupon.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('الكوبون غير موجود');
    assertNotPersonal(current);

    // القواعد المركّبة (نطاق/تواريخ) تُفحص على الحالة بعد الدمج لا على الحقول
    // المرسلة وحدها، وإلا مرّر تحديث جزئي كوبوناً غير متّسق.
    const merged = { ...toDiscountable(current), ...input };
    if (
      merged.scope === 'SPECIFIC_COURSES' &&
      (merged.courseIds?.length ?? 0) === 0
    ) {
      throw new BadRequestException(
        'اختر معسكراً واحداً على الأقل عند تحديد النطاق بمعسكرات بعينها',
      );
    }
    if (merged.startsAt && merged.expiresAt && merged.startsAt >= merged.expiresAt) {
      throw new BadRequestException('تاريخ الانتهاء يجب أن يلي تاريخ البدء');
    }
    if (input.courseIds) {
      await this.assertCoursesExist(merged.scope, input.courseIds);
    }

    try {
      return await this.prisma.coupon.update({ where: { id }, data: input });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('يوجد كوبون بهذا الرمز مسبقاً');
      }
      throw error;
    }
  }

  /**
   * كوبون استُخدم لا يُحذف — سجلّ الاستهلاك جزء من التاريخ المالي.
   * التعطيل يمنع أي استخدام لاحق ويُبقي الأثر.
   */
  async remove(id: string): Promise<{ deleted: boolean; deactivated: boolean }> {
    const coupon = await this.prisma.coupon.findUnique({
      where: { id },
      select: { id: true, redemptionCount: true, kind: true },
    });
    if (!coupon) throw new NotFoundException('الكوبون غير موجود');
    assertNotPersonal(coupon);

    if (coupon.redemptionCount > 0) {
      await this.prisma.coupon.update({
        where: { id },
        data: { isActive: false },
      });
      return { deleted: false, deactivated: true };
    }

    await this.prisma.coupon.delete({ where: { id } });
    return { deleted: true, deactivated: false };
  }

  async listForAdmin(query: ListCouponsQuery) {
    const where: Prisma.CouponWhereInput = {
      // أكواد السفراء الشخصية لها شاشتها في «برنامج السفراء» — لا تُغرق هذه القائمة.
      kind: 'GENERAL',
      ...(query.isActive === undefined ? {} : { isActive: query.isActive }),
      ...(query.search
        ? {
            OR: [
              { code: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.coupon.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { _count: { select: { redemptions: true } } },
      }),
      this.prisma.coupon.count({ where }),
    ]);

    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async getForAdmin(id: string) {
    const coupon = await this.prisma.coupon.findUnique({
      where: { id },
      include: {
        redemptions: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: {
            user: { select: { fullName: true, email: true } },
            payment: { select: { amount: true, status: true, paidAt: true } },
          },
        },
      },
    });
    if (!coupon) throw new NotFoundException('الكوبون غير موجود');
    return coupon;
  }

  /** نطاق «دورات بعينها» بمعرّف دورة محذوفة يجعل الكوبون غير قابل للاستخدام. */
  private async assertCoursesExist(
    scope: string | undefined,
    courseIds: string[] | undefined,
  ): Promise<void> {
    if (scope !== 'SPECIFIC_COURSES' || !courseIds?.length) return;
    const found = await this.prisma.course.count({
      where: { id: { in: courseIds }, deletedAt: null },
    });
    if (found !== courseIds.length) {
      throw new BadRequestException('بعض المعسكرات المحدّدة غير موجودة');
    }
  }
}

function toDiscountable(coupon: Coupon): DiscountableCoupon {
  return {
    type: coupon.type,
    value: Number(coupon.value),
    maxDiscount: coupon.maxDiscount === null ? null : Number(coupon.maxDiscount),
    minAmount: coupon.minAmount === null ? null : Number(coupon.minAmount),
    scope: coupon.scope,
    courseIds: coupon.courseIds,
    maxRedemptions: coupon.maxRedemptions,
    maxPerUser: coupon.maxPerUser,
    redemptionCount: coupon.redemptionCount,
    startsAt: coupon.startsAt,
    expiresAt: coupon.expiresAt,
    isActive: coupon.isActive,
  };
}

/**
 * كود السفير الشخصي لا يُعدَّل ولا يُحذف من محرّر الكوبونات العام: نسبته
 * وأهليته تتغيّران من «برنامج السفراء» وحده حيث يُكتب سجل التدقيق.
 */
function assertNotPersonal(coupon: { kind?: string | null }): void {
  if (coupon.kind === 'AMBASSADOR_PERSONAL') {
    throw new BadRequestException(
      'هذا كود سفير شخصي — يُدار من «برنامج السفراء ← خصم السفراء» ليُسجَّل التغيير',
    );
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: string }).code === 'P2002'
  );
}
