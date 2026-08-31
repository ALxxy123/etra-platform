import type {
  Badge,
  BadgeEvaluationResult,
  BadgeEventType,
  BadgeRule,
  Prisma,
  UserBadge,
} from '@prisma/client';
import type { EvaluableRule } from './badge-eligibility';

/** رمز الحقن (DI token) للـ repository */
export const BADGES_REPOSITORY = Symbol('BADGES_REPOSITORY');

export type AwardInput = {
  userId: string;
  badgeId: string;
  awardReason?: string;
  sourceEventId?: string;
};

export type LogEventInput = {
  userId: string;
  eventType: BadgeEventType;
  result: BadgeEvaluationResult;
  eventData?: Prisma.InputJsonValue;
  badgeId?: string;
  sourceEventId?: string;
  detail?: string;
};

export interface IBadgesRepository {
  /**
   * قواعد الأوسمة **الفعّالة** لنوع حدث بعينه، وأوسمتها فعّالة غير محذوفة.
   * استعلام واحد على الفهرس `(eventType, active)`.
   */
  activeRulesForEvent(eventType: BadgeEventType): Promise<EvaluableRule[]>;

  /** أي هذه الأوسمة مُنح للمستخدم أصلاً — استعلام واحد بقائمة `IN`. */
  awardedBadgeIds(userId: string, badgeIds: string[]): Promise<string[]>;

  /**
   * يمنح الوسام. يُرجع `null` إن كان ممنوحاً أصلاً بدل أن يرمي — الازدواج
   * حالة متوقّعة (إعادة إرسال حدث) لا خطأ.
   */
  award(input: AwardInput): Promise<UserBadge | null>;

  /** يكتب صفّاً في سجلّ التدقيق. لا يرمي أبداً. */
  logEvent(input: LogEventInput): Promise<void>;

  // ─── قراءات المستخدم ───
  listActive(): Promise<Badge[]>;
  findBySlug(slug: string): Promise<(Badge & { rules: BadgeRule[] }) | null>;
  listUserBadges(userId: string): Promise<(UserBadge & { badge: Badge })[]>;

  // ─── إدارة ───
  listAll(): Promise<(Badge & { _count: { rules: number; awards: number } })[]>;
  findById(id: string): Promise<Badge | null>;
  create(data: Prisma.BadgeCreateInput): Promise<Badge>;
  update(id: string, data: Prisma.BadgeUpdateInput): Promise<Badge>;
  softDelete(id: string): Promise<void>;

  listRules(badgeId: string): Promise<BadgeRule[]>;
  createRule(data: Prisma.BadgeRuleUncheckedCreateInput): Promise<BadgeRule>;
  updateRule(id: string, data: Prisma.BadgeRuleUpdateInput): Promise<BadgeRule>;
  deleteRule(id: string): Promise<void>;

  listEvents(params: {
    userId?: string;
    badgeId?: string;
    result?: BadgeEvaluationResult;
    take: number;
  }): Promise<unknown[]>;
}
