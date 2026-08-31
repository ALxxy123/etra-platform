import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type {
  Badge,
  BadgeEvaluationResult,
  BadgeEventType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  eligibleBadgeIds,
  groupByBadge,
  requiredMetrics,
} from './badge-eligibility';
import { resolveMetrics, type BadgeEventData } from './badge-metrics';
import {
  BADGES_REPOSITORY,
  type IBadgesRepository,
} from './badges.repository';

/** الحدث الذي يُقيَّم. */
export type BadgeEvent = {
  userId: string;
  eventType: BadgeEventType;
  /** بيانات الحدث — منها تُقرأ مقاييس `EVENT_*` بلا استعلام. */
  data?: Record<string, unknown>;
  /**
   * مفتاح مصدر الحدث (`enrollment:<id>`). للتتبّع لا للحراسة — الحارس ضد
   * الازدواج هو `UNIQUE(userId, badgeId)` في القاعدة.
   */
  sourceEventId?: string;
};

@Injectable()
export class BadgesService {
  private readonly logger = new Logger(BadgesService.name);

  constructor(
    @Inject(BADGES_REPOSITORY) private readonly badges: IBadgesRepository,
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * قلب المحرّك: يقيّم قواعد هذا الحدث ويمنح ما استُحقّ.
   *
   * ### عدد الاستعلامات
   *
   * `١ (القواعد) + ١ (الممنوح سابقاً) + عدد المقاييس المتمايزة + كتابات المنح`
   *
   * وهو **مستقلّ عن عدد الأوسمة**: مئة وسام تشترط «عدد الدورات المكتملة»
   * تُنتج استعلام عدٍّ واحداً. هذا مقصود لأن التقييم يجري داخل إكمال الدورة
   * وتسوية الدفعة حين لا يوجد Redis — أي في المسار الذي ينتظره المستخدم.
   *
   * ### لا يرمي أبداً
   *
   * كل مسار مُغلَّف: فشل منح وسام لا يجوز أن يُفشل تسجيلاً في دورة ولا دفعةً
   * تمّت. الفشل يُكتب في سجلّ التدقيق بنتيجة `ERROR` ويُسجَّل في اللوق.
   */
  async evaluate(event: BadgeEvent): Promise<void> {
    try {
      const rules = await this.badges.activeRulesForEvent(event.eventType);
      if (rules.length === 0) {
        await this.badges.logEvent({
          userId: event.userId,
          eventType: event.eventType,
          result: 'NO_RULES',
          eventData: event.data as Prisma.InputJsonValue,
          sourceEventId: event.sourceEventId,
        });
        return;
      }

      const grouped = groupByBadge(rules);
      const candidateIds = [...grouped.keys()];

      // استعلام واحد يستبعد ما مُنح أصلاً — قبل حساب أي مقياس، فلا يُحسب
      // شيء لأوسمة يملكها المستخدم منذ شهور.
      const alreadyAwarded = new Set(
        await this.badges.awardedBadgeIds(event.userId, candidateIds),
      );
      for (const badgeId of alreadyAwarded) {
        await this.badges.logEvent({
          userId: event.userId,
          eventType: event.eventType,
          result: 'ALREADY_AWARDED',
          badgeId,
          sourceEventId: event.sourceEventId,
        });
      }

      const pending = new Map(
        [...grouped].filter(([badgeId]) => !alreadyAwarded.has(badgeId)),
      );
      if (pending.size === 0) return;

      const pendingRules = [...pending.values()].flat();
      const metrics = await resolveMetrics(
        this.prisma,
        event.userId,
        requiredMetrics(pendingRules),
        event.data as BadgeEventData,
      );

      const eligible = new Set(eligibleBadgeIds(pending, metrics));

      for (const badgeId of pending.keys()) {
        if (!eligible.has(badgeId)) {
          await this.badges.logEvent({
            userId: event.userId,
            eventType: event.eventType,
            result: 'NOT_ELIGIBLE',
            badgeId,
            sourceEventId: event.sourceEventId,
          });
          continue;
        }
        await this.awardOne(event, badgeId);
      }
    } catch (error) {
      this.logger.error(
        `فشل تقييم أوسمة ${event.eventType} للمستخدم ${event.userId}: ${String(error)}`,
      );
      await this.badges.logEvent({
        userId: event.userId,
        eventType: event.eventType,
        result: 'ERROR',
        sourceEventId: event.sourceEventId,
        detail: String(error).slice(0, 500),
      });
    }
  }

  /**
   * منح وسام واحد وإشعار صاحبه.
   *
   * الإشعار **بعد** نجاح المنح لا قبله، وبشرط أن يكون المنح جديداً: إعادة
   * تشغيل حدث قديم يجب ألّا تُعيد تهنئة المستخدم بوسام يملكه منذ شهر.
   */
  private async awardOne(event: BadgeEvent, badgeId: string): Promise<void> {
    const awarded = await this.badges.award({
      userId: event.userId,
      badgeId,
      awardReason: `استُحقّ عند: ${event.eventType}`,
      sourceEventId: event.sourceEventId,
    });

    if (!awarded) {
      // سبق أن مُنح بين استعلام الاستبعاد وهذه اللحظة — حدثان متوازيان.
      await this.badges.logEvent({
        userId: event.userId,
        eventType: event.eventType,
        result: 'ALREADY_AWARDED',
        badgeId,
        sourceEventId: event.sourceEventId,
      });
      return;
    }

    await this.badges.logEvent({
      userId: event.userId,
      eventType: event.eventType,
      result: 'AWARDED',
      badgeId,
      eventData: event.data as Prisma.InputJsonValue,
      sourceEventId: event.sourceEventId,
    });

    const badge = await this.badges.findById(badgeId);
    if (!badge) return;

    // الإشعار يركب تدفّق `/notifications` القائم، فيظهر في مركز الإشعارات
    // ويُبثّ عبر Socket.io بلا عمل إضافي. وفشله لا يُبطل الوسام.
    await this.notifications
      .create({
        userId: event.userId,
        type: 'BADGE',
        title: '🎉 حصلت على وسام جديد',
        message: badge.name,
        data: { badgeId: badge.id, slug: badge.slug, icon: badge.icon },
      })
      .catch((error: unknown) => {
        this.logger.error(
          `تعذّر إشعار المستخدم ${event.userId} بوسام ${badge.slug}: ${String(error)}`,
        );
      });
  }

  // ───────────────────────────── قراءات المستخدم ─────────────────────────────

  listActive(): Promise<Badge[]> {
    return this.badges.listActive();
  }

  async findBySlug(slug: string) {
    const badge = await this.badges.findBySlug(slug);
    if (!badge) throw new NotFoundException('الوسام غير موجود');
    return badge;
  }

  listMine(userId: string) {
    return this.badges.listUserBadges(userId);
  }

  // ──────────────────────────────── الإدارة ────────────────────────────────

  listAll() {
    return this.badges.listAll();
  }

  create(data: Prisma.BadgeCreateInput): Promise<Badge> {
    return this.badges.create(data);
  }

  async update(id: string, data: Prisma.BadgeUpdateInput): Promise<Badge> {
    await this.ensureExists(id);
    return this.badges.update(id, data);
  }

  async remove(id: string): Promise<void> {
    await this.ensureExists(id);
    await this.badges.softDelete(id);
  }

  async listRules(badgeId: string) {
    await this.ensureExists(badgeId);
    return this.badges.listRules(badgeId);
  }

  async createRule(data: Prisma.BadgeRuleUncheckedCreateInput) {
    await this.ensureExists(data.badgeId);
    return this.badges.createRule(data);
  }

  updateRule(id: string, data: Prisma.BadgeRuleUpdateInput) {
    return this.badges.updateRule(id, data);
  }

  deleteRule(id: string) {
    return this.badges.deleteRule(id);
  }

  listEvents(params: {
    userId?: string;
    badgeId?: string;
    result?: BadgeEvaluationResult;
    take?: number;
  }) {
    return this.badges.listEvents({ ...params, take: params.take ?? 100 });
  }

  /**
   * منح يدوي من لوحة الإدارة — المسار الوحيد الذي لا يمرّ بالقواعد.
   *
   * وُجد لأوسمة لا يمكن التعبير عنها بشرط آلي (مساهمة في مجتمع، فوز في
   * مسابقة). ومحصور بالأدمن ومُسجَّل في التدقيق كغيره.
   */
  async awardManually(params: {
    userId: string;
    badgeId: string;
    reason?: string;
  }): Promise<void> {
    const badge = await this.badges.findById(params.badgeId);
    if (!badge) throw new NotFoundException('الوسام غير موجود');

    const user = await this.prisma.user.findFirst({
      where: { id: params.userId, deletedAt: null },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('المستخدم غير موجود');

    const event: BadgeEvent = {
      userId: params.userId,
      eventType: 'ADMIN_CUSTOM',
      sourceEventId: `admin:${params.badgeId}:${params.userId}`,
      data: { reason: params.reason },
    };

    const awarded = await this.badges.award({
      userId: params.userId,
      badgeId: params.badgeId,
      awardReason: params.reason ?? 'منح يدوي من الإدارة',
      sourceEventId: event.sourceEventId,
    });

    if (!awarded) {
      throw new BadRequestException('هذا الوسام ممنوح لهذا المستخدم بالفعل');
    }

    await this.badges.logEvent({
      userId: params.userId,
      eventType: 'ADMIN_CUSTOM',
      result: 'AWARDED',
      badgeId: params.badgeId,
      sourceEventId: event.sourceEventId,
      detail: params.reason,
    });

    await this.notifications
      .create({
        userId: params.userId,
        type: 'BADGE',
        title: '🎉 حصلت على وسام جديد',
        message: badge.name,
        data: { badgeId: badge.id, slug: badge.slug, icon: badge.icon },
      })
      .catch(() => undefined);
  }

  private async ensureExists(id: string): Promise<void> {
    const badge = await this.badges.findById(id);
    if (!badge) throw new NotFoundException('الوسام غير موجود');
  }
}
