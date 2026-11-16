import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { Coupon, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { SETTINGS_CATALOG } from '../settings/settings.catalog';
import { SettingsService } from '../settings/settings.service';
import { AMBASSADOR_AUDIT, AmbassadorAuditService } from './ambassador-audit.service';
import {
  PERSONAL_DISCOUNT_STATUS_TEXT,
  UNLIMITED_USES,
  generatePersonalDiscountCode,
  personalDiscountStatus,
  usesLimit,
} from './ambassador-discount';
import { ACTIVE_MEMBERSHIP, ADMITTED_PROFILE, membershipState } from './ambassador-membership';

export type PersonalDiscountPolicy = {
  enabled: boolean;
  percent: number;
  /** `0` = بلا حدّ أثناء العضوية النشطة. */
  maxUses: number;
  combineWithStudentDiscount: boolean;
};

export type UpdatePolicyInput = Partial<PersonalDiscountPolicy> & {
  /** يطبّق النسبة والحدّ الجديدين على الأكواد القائمة أيضاً. */
  applyToExisting?: boolean;
  reason: string;
};

export type UpdatePersonalDiscountInput = {
  isActive?: boolean;
  percent?: number;
  maxUses?: number;
  expiresAt?: Date | null;
  scope?: 'ALL' | 'COURSES' | 'SPECIFIC_COURSES';
  courseIds?: string[];
  reason: string;
};

const POLICY_KEYS = {
  enabled: 'ambassadorPerks.personalDiscountEnabled',
  percent: 'ambassadorPerks.personalDiscountPercent',
  maxUses: 'ambassadorPerks.personalDiscountMaxUses',
  combineWithStudentDiscount: 'ambassadorPerks.personalDiscountCombineWithStudent',
} as const;

const DESCRIPTION = 'خصم السفير الشخصي — هدية إترا';

const money = (value: unknown) => Math.round(Number(value ?? 0) * 100) / 100;

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002';
}

/**
 * خصم السفير الشخصي: إصدار الكود، عرضه لصاحبه، وإدارته.
 *
 * الكود **كوبون في النظام القائم** (`coupons`): حسابه وحجزه واستهلاكه
 * وفاتورته واسترداده كلها من `CouponsService` و`checkout-pricing`. هذه
 * الخدمة لا تحسب خصماً ولا تمسّ دفعة.
 */
@Injectable()
export class AmbassadorDiscountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AmbassadorAuditService,
    @Optional() private readonly settings?: SettingsService,
  ) {}

  async policy(): Promise<PersonalDiscountPolicy> {
    const all = this.settings ? await this.settings.getAll() : null;
    const read = <K extends keyof typeof POLICY_KEYS>(key: K) =>
      (all ? all[POLICY_KEYS[key]] : SETTINGS_CATALOG[POLICY_KEYS[key]].default) as PersonalDiscountPolicy[K];
    return {
      enabled: read('enabled'),
      percent: read('percent'),
      maxUses: read('maxUses'),
      combineWithStudentDiscount: read('combineWithStudentDiscount'),
    };
  }

  // ───────────────────────────── الإصدار ─────────────────────────────

  findForUser(userId: string, db: Prisma.TransactionClient = this.prisma) {
    return db.coupon.findFirst({
      where: { kind: 'AMBASSADOR_PERSONAL', ownerUserId: userId },
    });
  }

  /** كود غير مستعمل. يُختار قبل المعاملة: تصادم داخلها يُسقطها كلها. */
  async freshCode(): Promise<string> {
    for (let attempt = 0; attempt < 6; attempt++) {
      const code = generatePersonalDiscountCode();
      const taken = await this.prisma.coupon.findUnique({
        where: { code },
        select: { id: true },
      });
      if (!taken) return code;
    }
    throw new Error('تعذّر توليد كود خصم فريد');
  }

  /**
   * يصدر الكود داخل معاملة قائمة (قبول الطلب). المنادي يحمل قفل السفير، ويفحص
   * هنا وجود كود سابق: سفير أُعيد قبوله يحتفظ بكوده ولا يحصل على ثانٍ.
   */
  async issueInTransaction(
    tx: Prisma.TransactionClient,
    params: { userId: string; code: string; actorId?: string | null; policy: PersonalDiscountPolicy },
  ): Promise<{ coupon: Coupon; created: boolean }> {
    const existing = await this.findForUser(params.userId, tx);
    if (existing) return { coupon: existing, created: false };
    const coupon = await tx.coupon.create({
      data: {
        code: params.code,
        description: DESCRIPTION,
        type: 'PERCENTAGE',
        value: params.policy.percent,
        scope: 'ALL',
        maxPerUser: usesLimit(params.policy.maxUses),
        kind: 'AMBASSADOR_PERSONAL',
        ownerUserId: params.userId,
        createdById: params.actorId ?? null,
      },
    });
    await this.audit.record(
      {
        action: AMBASSADOR_AUDIT.DISCOUNT_ISSUED,
        actorId: params.actorId ?? null,
        targetUserId: params.userId,
        entityType: 'coupon',
        entityId: coupon.id,
        metadata: { code: coupon.code, percent: params.policy.percent },
      },
      tx,
    );
    return { coupon, created: true };
  }

  /**
   * يضمن كود السفير النشط — متكرّر الأمان. يُنادى عند فتح اللوحة وفي المزامنة،
   * فالسفراء القائمون قبل هذه الميزة يحصلون على كودهم بلا خطوة يدوية. الفهرس
   * الفريد الجزئي (`coupons_personal_owner_key`) يحسم أي تسابق بين طلبين.
   */
  async ensureForActiveMember(userId: string, actorId: string | null = null): Promise<Coupon | null> {
    const existing = await this.findForUser(userId);
    if (existing) return existing;
    const member = await this.prisma.ambassadorProfile.findFirst({
      where: { AND: [ACTIVE_MEMBERSHIP, { userId }] },
      select: { id: true },
    });
    if (!member) return null;
    const policy = await this.policy();
    const code = await this.freshCode();
    try {
      const { coupon } = await this.prisma.$transaction((tx) =>
        this.issueInTransaction(tx, { userId, code, actorId, policy }),
      );
      return coupon;
    } catch (error) {
      if (isUniqueViolation(error)) return this.findForUser(userId);
      throw error;
    }
  }

  /** مزامنة السفراء الحاليين: كود لكل عضوية نشطة بلا كود. تُعاد بأمان. */
  async backfill(actorId: string): Promise<{ created: number; alreadyHad: number; eligible: number }> {
    const members = await this.prisma.ambassadorProfile.findMany({
      where: ACTIVE_MEMBERSHIP,
      select: { userId: true },
    });
    const owners = new Set(
      (
        await this.prisma.coupon.findMany({
          where: { kind: 'AMBASSADOR_PERSONAL', ownerUserId: { in: members.map((m) => m.userId) } },
          select: { ownerUserId: true },
        })
      ).map((row) => row.ownerUserId),
    );
    let created = 0;
    for (const member of members) {
      if (owners.has(member.userId)) continue;
      const before = await this.findForUser(member.userId);
      if (before) continue;
      if (await this.ensureForActiveMember(member.userId, actorId)) created += 1;
    }
    return { created, alreadyHad: members.length - created, eligible: members.length };
  }

  // ───────────────────────────── السفير ─────────────────────────────

  /** بطاقة «هدية من إترا لك» — الحالة هنا هي نفسها ما يحكم القبول عند الدفع. */
  async mine(userId: string) {
    const profile = await this.prisma.ambassadorProfile.findFirst({
      where: { AND: [ADMITTED_PROFILE, { userId }] },
      select: {
        isActive: true,
        deletedAt: true,
        user: { select: { status: true, deletedAt: true } },
      },
    });
    const state = membershipState(profile);
    if (state === 'NONE') return null;
    const policy = await this.policy();
    const coupon =
      state === 'ACTIVE' ? await this.ensureForActiveMember(userId) : await this.findForUser(userId);
    if (!coupon) return null;
    const usage = await this.usage([coupon.id]);
    const status = personalDiscountStatus({
      programEnabled: policy.enabled,
      membershipActive: state === 'ACTIVE',
      isActive: coupon.isActive,
      startsAt: coupon.startsAt,
      expiresAt: coupon.expiresAt,
    });
    const limit = coupon.maxPerUser >= UNLIMITED_USES ? null : coupon.maxPerUser;
    return {
      code: coupon.code,
      percent: Number(coupon.value),
      status,
      statusText: PERSONAL_DISCOUNT_STATUS_TEXT[status],
      usable: status === 'ACTIVE',
      uses: usage.get(coupon.id)?.uses ?? 0,
      maxUses: limit,
      totalSaved: usage.get(coupon.id)?.saved ?? 0,
      expiresAt: coupon.expiresAt,
      scope: coupon.scope,
      combineWithStudentDiscount: policy.combineWithStudentDiscount,
      terms: this.terms({
        percent: Number(coupon.value),
        limit,
        expiresAt: coupon.expiresAt,
        scope: coupon.scope,
        combine: policy.combineWithStudentDiscount,
      }),
    };
  }

  /** شروط الاستخدام كما تُطبَّق فعلاً — تُبنى من قيم الكود والسياسة لا من نصّ ثابت. */
  private terms(input: {
    percent: number;
    limit: number | null;
    expiresAt: Date | null;
    scope: string;
    combine: boolean;
  }): string[] {
    return [
      `خصم ${input.percent}٪ على مشترياتك الشخصية المؤهَّلة من منصة إترا.`,
      'الكود شخصي ومربوط بحسابك: لا يعمل من أي حساب آخر، ولا تجوز مشاركته أو بيعه.',
      input.scope === 'SPECIFIC_COURSES'
        ? 'يسري على معسكرات محدّدة تختارها إدارة إترا.'
        : input.scope === 'COURSES'
          ? 'يسري على المعسكرات.'
          : 'يسري على المشتريات التي تقبل كوبونات الخصم في المنصة.',
      input.combine
        ? 'يُضاف إلى خصم الطالب الجامعي إن كان حسابك موثَّقاً، ولا يُجمع مع كوبون آخر.'
        : 'لا يُجمع مع خصومات أخرى: لا مع كوبون آخر، ولا مع خصم الطالب الجامعي (تحصل على الأفضل منهما).',
      'المشتريات بهذا الكود لا تُحتسب إحالةً ولا تدخل في عمولات أي سفير.',
      input.limit === null
        ? 'متاح طوال عضويتك النشطة في برنامج السفراء.'
        : `متاح ${input.limit} مرة خلال عضويتك النشطة في برنامج السفراء.`,
      ...(input.expiresAt
        ? [`ينتهي في ${new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium', calendar: 'gregory', timeZone: 'Asia/Riyadh' }).format(input.expiresAt)}.`]
        : []),
      'يتوقف الكود عند إيقاف العضوية أو انتهائها، ولإدارة إترا تعديل شروطه أو إيقافه.',
    ];
  }

  private async usage(couponIds: string[]) {
    const out = new Map<string, { uses: number; saved: number }>();
    if (!couponIds.length) return out;
    const rows = await this.prisma.couponRedemption.groupBy({
      by: ['couponId'],
      where: { couponId: { in: couponIds } },
      _count: { _all: true },
      _sum: { discountAmount: true },
    });
    for (const row of rows) {
      out.set(row.couponId, { uses: row._count._all, saved: money(row._sum.discountAmount) });
    }
    return out;
  }

  // ───────────────────────────── الأدمن ─────────────────────────────

  async adminList({ search, page = 1 }: { search?: string; page?: number } = {}) {
    const where: Prisma.CouponWhereInput = { kind: 'AMBASSADOR_PERSONAL' };
    if (search) {
      const contains = { contains: search, mode: 'insensitive' } as const;
      where.OR = [
        { code: contains },
        { owner: { fullName: contains } },
        { owner: { email: contains } },
        { owner: { ambassadorProfile: { code: contains } } },
      ];
    }
    const pageSize = 30;
    const [policy, total] = await Promise.all([
      this.policy(),
      this.prisma.coupon.count({ where }),
    ]);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const currentPage = Math.min(page, totalPages);
    const coupons = await this.prisma.coupon.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (currentPage - 1) * pageSize,
      take: pageSize,
      include: {
        owner: {
          select: {
            id: true,
            fullName: true,
            email: true,
            status: true,
            deletedAt: true,
            ambassadorProfile: { select: { code: true, isActive: true, deletedAt: true } },
          },
        },
      },
    });
    const ids = coupons.map((c) => c.id);
    const [usage, attempts, missing] = await Promise.all([
      this.usage(ids),
      ids.length
        ? this.prisma.ambassadorAuditEvent.groupBy({
            by: ['entityId'],
            where: {
              action: AMBASSADOR_AUDIT.DISCOUNT_UNAUTHORIZED_ATTEMPT,
              entityId: { in: ids },
            },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      this.prisma.ambassadorProfile.count({
        where: {
          AND: [
            ACTIVE_MEMBERSHIP,
            { user: { ownedCoupons: { none: { kind: 'AMBASSADOR_PERSONAL' } } } },
          ],
        },
      }),
    ]);
    const attemptsBy = new Map(attempts.map((row) => [row.entityId, row._count._all]));
    return {
      policy,
      page: currentPage,
      totalPages,
      /** سفراء نشطون بلا كود بعد — تعالجهم «مزامنة الأكواد». */
      missing,
      items: coupons.map((coupon) => {
        const profile = coupon.owner?.ambassadorProfile ?? null;
        const state = membershipState(
          profile && coupon.owner
            ? { ...profile, user: { status: coupon.owner.status, deletedAt: coupon.owner.deletedAt } }
            : null,
        );
        const status = personalDiscountStatus({
          programEnabled: policy.enabled,
          membershipActive: state === 'ACTIVE',
          isActive: coupon.isActive,
          startsAt: coupon.startsAt,
          expiresAt: coupon.expiresAt,
        });
        return {
          id: coupon.id,
          code: coupon.code,
          percent: Number(coupon.value),
          isActive: coupon.isActive,
          status,
          statusText: PERSONAL_DISCOUNT_STATUS_TEXT[status],
          maxUses: coupon.maxPerUser >= UNLIMITED_USES ? null : coupon.maxPerUser,
          expiresAt: coupon.expiresAt,
          scope: coupon.scope,
          courseIds: coupon.courseIds,
          createdAt: coupon.createdAt,
          ambassador: coupon.owner
            ? {
                userId: coupon.owner.id,
                fullName: coupon.owner.fullName,
                email: coupon.owner.email,
                referralCode: profile?.code ?? null,
                membership: state,
              }
            : null,
          uses: usage.get(coupon.id)?.uses ?? 0,
          totalDiscount: usage.get(coupon.id)?.saved ?? 0,
          unauthorizedAttempts: attemptsBy.get(coupon.id) ?? 0,
        };
      }),
    };
  }

  /** الاستخدامات والمبالغ المخفّضة ومحاولات الاستعمال غير المصرّح بها لكود واحد. */
  async adminDetail(couponId: string) {
    const coupon = await this.prisma.coupon.findFirst({
      where: { id: couponId, kind: 'AMBASSADOR_PERSONAL' },
      include: {
        redemptions: {
          orderBy: { createdAt: 'desc' },
          take: 100,
          include: {
            payment: {
              select: {
                id: true,
                amount: true,
                originalAmount: true,
                status: true,
                paidAt: true,
                description: true,
              },
            },
          },
        },
      },
    });
    if (!coupon) throw new NotFoundException('كود السفير غير موجود');
    const events = await this.audit.list({ scope: 'discount', entityId: couponId });
    return {
      id: coupon.id,
      code: coupon.code,
      redemptions: coupon.redemptions.map((row) => ({
        id: row.id,
        createdAt: row.createdAt,
        discountAmount: money(row.discountAmount),
        payment: {
          id: row.payment.id,
          amount: money(row.payment.amount),
          originalAmount: row.payment.originalAmount === null ? null : money(row.payment.originalAmount),
          status: row.payment.status,
          paidAt: row.payment.paidAt,
          description: row.payment.description,
        },
      })),
      events: events.items,
    };
  }

  /** تعديل كود سفير واحد. كل تغيير يُكتب في سجل التدقيق بما قبله وما بعده. */
  async adminUpdate(couponId: string, input: UpdatePersonalDiscountInput, actorId: string) {
    const scope = input.scope;
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "coupons" WHERE "id" = ${couponId}::uuid FOR UPDATE`;
      const current = await tx.coupon.findFirst({
        where: { id: couponId, kind: 'AMBASSADOR_PERSONAL' },
      });
      if (!current) throw new NotFoundException('كود السفير غير موجود');
      const nextScope = scope ?? current.scope;
      const nextCourseIds = nextScope === 'SPECIFIC_COURSES'
        ? [...new Set(input.courseIds ?? current.courseIds)]
        : [];
      if ((scope !== undefined || input.courseIds !== undefined) && nextScope === 'SPECIFIC_COURSES') {
        if (nextCourseIds.length === 0) {
          throw new BadRequestException('اختر معسكراً واحداً على الأقل عند تحديد النطاق بمعسكرات بعينها');
        }
        const found = await tx.course.count({ where: { id: { in: nextCourseIds }, deletedAt: null } });
        if (found !== nextCourseIds.length) throw new BadRequestException('بعض المعسكرات المحدّدة غير موجودة');
      }
      const data: Prisma.CouponUpdateInput = {};
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      const change = (key: string, from: unknown, to: unknown, apply: () => void) => {
        if (JSON.stringify(from) === JSON.stringify(to)) return;
        before[key] = from;
        after[key] = to;
        apply();
      };
      if (input.isActive !== undefined) {
        change('isActive', current.isActive, input.isActive, () => (data.isActive = input.isActive));
      }
      if (input.percent !== undefined) {
        change('percent', Number(current.value), input.percent, () => (data.value = input.percent));
      }
      if (input.maxUses !== undefined) {
        const limit = usesLimit(input.maxUses);
        change('maxUses', current.maxPerUser, limit, () => (data.maxPerUser = limit));
      }
      if (input.expiresAt !== undefined) {
        change(
          'expiresAt',
          current.expiresAt?.toISOString() ?? null,
          input.expiresAt?.toISOString() ?? null,
          () => (data.expiresAt = input.expiresAt),
        );
      }
      if (scope !== undefined) {
        change('scope', current.scope, scope, () => (data.scope = scope));
      }
      if (scope !== undefined || input.courseIds !== undefined) {
        change('courseIds', current.courseIds, nextCourseIds, () => (data.courseIds = nextCourseIds));
      }
      if (!Object.keys(after).length) return { id: current.id, changed: false };
      await tx.coupon.update({ where: { id: couponId }, data });
      await this.audit.record(
        {
          action: AMBASSADOR_AUDIT.DISCOUNT_UPDATED,
          actorId,
          targetUserId: current.ownerUserId,
          entityType: 'coupon',
          entityId: couponId,
          metadata: { code: current.code, reason: input.reason, before, after } as Prisma.InputJsonValue,
        },
        tx,
      );
      return { id: current.id, changed: true };
    });
  }

  /**
   * السياسة العامة. تُكتب في جدول الإعدادات مع سجل تدقيق في المعاملة نفسها،
   * واختيارياً تُطبَّق النسبة والحدّ على الأكواد القائمة.
   */
  async updatePolicy(input: UpdatePolicyInput, actorId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      // اقرأ الحالة السابقة بعد قفل الكتابة حتى يطابقها سجل التدقيق.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1293, 1)`;
      const stored = new Map((await tx.setting.findMany({
        where: { key: { in: Object.values(POLICY_KEYS) } },
        select: { key: true, value: true },
      })).map(({ key, value }) => [key, value]));
      const read = <K extends keyof typeof POLICY_KEYS>(key: K): PersonalDiscountPolicy[K] => {
        const setting = SETTINGS_CATALOG[POLICY_KEYS[key]];
        const parsed = setting.schema.safeParse(stored.get(POLICY_KEYS[key]));
        return (parsed.success ? parsed.data : setting.default) as PersonalDiscountPolicy[K];
      };
      const current: PersonalDiscountPolicy = {
        enabled: read('enabled'),
        percent: read('percent'),
        maxUses: read('maxUses'),
        combineWithStudentDiscount: read('combineWithStudentDiscount'),
      };
      const next: PersonalDiscountPolicy = {
        enabled: input.enabled ?? current.enabled,
        percent: input.percent ?? current.percent,
        maxUses: input.maxUses ?? current.maxUses,
        combineWithStudentDiscount: input.combineWithStudentDiscount ?? current.combineWithStudentDiscount,
      };
      const changed = (Object.keys(POLICY_KEYS) as Array<keyof typeof POLICY_KEYS>).filter(
        (key) => current[key] !== next[key],
      );
      if (!changed.length && !input.applyToExisting) return { policy: current, updatedCoupons: 0 };
      for (const key of changed) {
        const settingKey = POLICY_KEYS[key];
        const parsed = SETTINGS_CATALOG[settingKey].schema.safeParse(next[key]);
        if (!parsed.success) throw new BadRequestException('قيمة غير صالحة في سياسة الخصم');
        await tx.setting.upsert({
          where: { key: settingKey },
          create: {
            key: settingKey,
            value: parsed.data,
            group: SETTINGS_CATALOG[settingKey].group,
          },
          update: { value: parsed.data },
        });
      }
      let count = 0;
      if (input.applyToExisting) {
        const result = await tx.coupon.updateMany({
          where: { kind: 'AMBASSADOR_PERSONAL' },
          data: { value: next.percent, maxPerUser: usesLimit(next.maxUses) },
        });
        count = result.count;
      }
      await this.audit.record(
        {
          action: AMBASSADOR_AUDIT.DISCOUNT_POLICY_UPDATED,
          actorId,
          entityType: 'policy',
          entityId: 'personal-discount',
          metadata: {
            reason: input.reason,
            before: current,
            after: next,
            appliedToExisting: Boolean(input.applyToExisting),
            updatedCoupons: count,
          } as Prisma.InputJsonValue,
        },
        tx,
      );
      return { policy: next, updatedCoupons: count };
    });
    this.settings?.invalidate();
    return result;
  }
}
