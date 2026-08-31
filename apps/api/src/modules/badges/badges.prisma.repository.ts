import { Injectable, Logger } from '@nestjs/common';
import type {
  Badge,
  BadgeEvaluationResult,
  BadgeEventType,
  BadgeRule,
  Prisma,
  UserBadge,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type { EvaluableRule } from './badge-eligibility';
import type {
  AwardInput,
  IBadgesRepository,
  LogEventInput,
} from './badges.repository';

@Injectable()
export class PrismaBadgesRepository implements IBadgesRepository {
  private readonly logger = new Logger(PrismaBadgesRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  activeRulesForEvent(eventType: BadgeEventType): Promise<EvaluableRule[]> {
    return this.prisma.badgeRule.findMany({
      where: {
        eventType,
        active: true,
        // الوسام المعطَّل أو المحذوف لا تُقيَّم قواعده — وإلا مُنح وسام
        // أوقفته الإدارة عمداً.
        badge: { active: true, deletedAt: null },
      },
      select: {
        badgeId: true,
        conditionType: true,
        operator: true,
        conditionValue: true,
      },
    });
  }

  async awardedBadgeIds(userId: string, badgeIds: string[]): Promise<string[]> {
    if (badgeIds.length === 0) return [];
    const rows = await this.prisma.userBadge.findMany({
      where: { userId, badgeId: { in: badgeIds } },
      select: { badgeId: true },
    });
    return rows.map((row) => row.badgeId);
  }

  /**
   * المنح. الازدواج يُكتشف بقيد `UNIQUE(userId, badgeId)` في القاعدة لا بفحص
   * سابق: الفحص ثم الكتابة سباقٌ يمرّ منه حدثان متوازيان معاً.
   *
   * ويُكشف `P2002` **بشكل الخطأ لا بـ`instanceof`** — نفس أسلوب
   * `wallet.service.ts`: `instanceof` يفشل حين تتعدّد نسخ `@prisma/client`
   * في الشجرة، وهو فشل صامت يظهر كأنه ازدواج حقيقي.
   */
  async award(input: AwardInput): Promise<UserBadge | null> {
    try {
      return await this.prisma.userBadge.create({
        data: {
          userId: input.userId,
          badgeId: input.badgeId,
          awardReason: input.awardReason,
          sourceEventId: input.sourceEventId,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  }

  /**
   * سجلّ التدقيق **لا يرمي أبداً**: فشل كتابة سطر تدقيق يجب ألّا يمنع منح
   * وسام ولا يُفشل التسجيل أو الدفعة التي وقع الحدث ضمنها.
   */
  async logEvent(input: LogEventInput): Promise<void> {
    try {
      await this.prisma.badgeEvent.create({
        data: {
          userId: input.userId,
          eventType: input.eventType,
          result: input.result,
          eventData: input.eventData,
          badgeId: input.badgeId,
          sourceEventId: input.sourceEventId,
          detail: input.detail,
        },
      });
    } catch (error) {
      this.logger.error(
        `تعذّر تسجيل حدث وسام للمستخدم ${input.userId}: ${String(error)}`,
      );
    }
  }

  listActive(): Promise<Badge[]> {
    return this.prisma.badge.findMany({
      where: { active: true, deletedAt: null },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
  }

  findBySlug(slug: string) {
    return this.prisma.badge.findFirst({
      where: { slug, active: true, deletedAt: null },
      include: { rules: { where: { active: true } } },
    });
  }

  listUserBadges(userId: string) {
    return this.prisma.userBadge.findMany({
      where: { userId, badge: { deletedAt: null } },
      include: { badge: true },
      orderBy: { awardedAt: 'desc' },
    });
  }

  listAll() {
    return this.prisma.badge.findMany({
      where: { deletedAt: null },
      include: { _count: { select: { rules: true, awards: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  findById(id: string): Promise<Badge | null> {
    return this.prisma.badge.findFirst({ where: { id, deletedAt: null } });
  }

  create(data: Prisma.BadgeCreateInput): Promise<Badge> {
    return this.prisma.badge.create({ data });
  }

  update(id: string, data: Prisma.BadgeUpdateInput): Promise<Badge> {
    return this.prisma.badge.update({ where: { id }, data });
  }

  /**
   * حذف ناعم لا صلب: الأوسمة الممنوحة تشير إلى الصفّ، وحذفه يمحو إنجازات
   * مستخدمين حقيقيين (`onDelete: Cascade` على `user_badges`).
   */
  async softDelete(id: string): Promise<void> {
    await this.prisma.badge.update({
      where: { id },
      data: { deletedAt: new Date(), active: false },
    });
  }

  listRules(badgeId: string): Promise<BadgeRule[]> {
    return this.prisma.badgeRule.findMany({
      where: { badgeId },
      orderBy: { createdAt: 'asc' },
    });
  }

  createRule(data: Prisma.BadgeRuleUncheckedCreateInput): Promise<BadgeRule> {
    return this.prisma.badgeRule.create({ data });
  }

  updateRule(id: string, data: Prisma.BadgeRuleUpdateInput): Promise<BadgeRule> {
    return this.prisma.badgeRule.update({ where: { id }, data });
  }

  async deleteRule(id: string): Promise<void> {
    // القاعدة تُحذف حذفاً صلباً: لا شيء يشير إليها، وإبقاؤها معطّلةً يراكم
    // صفوفاً تُربك من يقرأ شروط الوسام.
    await this.prisma.badgeRule.delete({ where: { id } });
  }

  listEvents(params: {
    userId?: string;
    badgeId?: string;
    result?: BadgeEvaluationResult;
    take: number;
  }) {
    return this.prisma.badgeEvent.findMany({
      where: {
        userId: params.userId,
        badgeId: params.badgeId,
        result: params.result,
      },
      include: {
        badge: { select: { name: true, slug: true } },
        user: { select: { fullName: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: params.take,
    });
  }
}

/**
 * كشف خرق قيد التفرّد بشكل الخطأ لا بنوعه.
 *
 * منسوخ عمداً من `wallet.service.ts` بدل استيراده: نسخة صغيرة مستقلة أهون من
 * ارتباط بين وحدتين لا علاقة بينهما. و`instanceof PrismaClientKnownRequestError`
 * يفشل صامتاً حين تتعدّد نسخ `@prisma/client` في شجرة الاعتماديات.
 */
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: string }).code === 'P2002'
  );
}
