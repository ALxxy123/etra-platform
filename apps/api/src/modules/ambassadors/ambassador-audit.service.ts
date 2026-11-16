import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';

/**
 * أحداث سجل تدقيق برنامج السفراء. الأسماء ثابتة — تُقرأ في التقارير والفلاتر.
 */
export const AMBASSADOR_AUDIT = {
  CHAT_OFFICIAL_MESSAGE: 'chat.official_message',
  CHAT_MESSAGE_HIDDEN: 'chat.message_hidden',
  CHAT_MESSAGE_RESTORED: 'chat.message_restored',
  CHAT_MESSAGE_PINNED: 'chat.message_pinned',
  CHAT_MESSAGE_UNPINNED: 'chat.message_unpinned',
  CHAT_MEMBER_MUTED: 'chat.member_muted',
  CHAT_MEMBER_UNMUTED: 'chat.member_unmuted',
  CHAT_REPORT_HANDLED: 'chat.report_handled',
  CHAT_DIRECT_REPLY: 'chat.direct_reply',
  CHAT_DIRECT_RESOLVED: 'chat.direct_resolved',
  CHAT_DIRECT_REOPENED: 'chat.direct_reopened',
  DISCOUNT_ISSUED: 'discount.issued',
  DISCOUNT_UPDATED: 'discount.updated',
  DISCOUNT_POLICY_UPDATED: 'discount.policy_updated',
  DISCOUNT_UNAUTHORIZED_ATTEMPT: 'discount.unauthorized_attempt',
  MEMBERSHIP_SUSPENDED: 'membership.suspended',
  MEMBERSHIP_REACTIVATED: 'membership.reactivated',
} as const;

export type AmbassadorAuditAction =
  (typeof AMBASSADOR_AUDIT)[keyof typeof AMBASSADOR_AUDIT];

export type AmbassadorAuditInput = {
  action: AmbassadorAuditAction;
  actorId?: string | null;
  targetUserId?: string | null;
  entityType: 'message' | 'thread' | 'member' | 'report' | 'coupon' | 'policy' | 'profile';
  entityId?: string | null;
  /** لا يوضع هنا نصّ رسالة خاصة ولا رمز مصادقة. */
  metadata?: Prisma.InputJsonValue;
};

@Injectable()
export class AmbassadorAuditService {
  private readonly logger = new Logger(AmbassadorAuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** داخل معاملة الإجراء نفسه: الإجراء وأثره يُحفظان معاً أو لا يُحفظ أيّهما. */
  record(input: AmbassadorAuditInput, db: Prisma.TransactionClient = this.prisma) {
    return db.ambassadorAuditEvent.create({
      data: {
        action: input.action,
        actorId: input.actorId ?? null,
        targetUserId: input.targetUserId ?? null,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        metadata: input.metadata,
      },
    });
  }

  /** لمسارات يجب ألا تفشل بسبب السجل (رفض كوبون مثلاً). */
  async recordSafely(input: AmbassadorAuditInput): Promise<void> {
    try {
      await this.record(input);
    } catch (error) {
      this.logger.error(`تعذّر حفظ حدث تدقيق ${input.action}: ${String(error)}`);
    }
  }

  async list(params: {
    scope?: 'chat' | 'discount' | 'membership';
    entityId?: string;
    page?: number;
  }) {
    const page = Math.max(1, Math.min(10_000, Math.floor(params.page ?? 1)));
    const take = 50;
    const where: Prisma.AmbassadorAuditEventWhereInput = {
      ...(params.scope ? { action: { startsWith: `${params.scope}.` } } : {}),
      ...(params.entityId ? { entityId: params.entityId } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.ambassadorAuditEvent.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * take,
        take,
      }),
      this.prisma.ambassadorAuditEvent.count({ where }),
    ]);
    const ids = [
      ...new Set(
        rows.flatMap((row) => [row.actorId, row.targetUserId]).filter((id): id is string => Boolean(id)),
      ),
    ];
    const users = ids.length
      ? await this.prisma.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, fullName: true, email: true },
        })
      : [];
    const byId = new Map(users.map((user) => [user.id, user]));
    return {
      items: rows.map((row) => ({
        id: row.id,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        metadata: row.metadata,
        createdAt: row.createdAt,
        actor: row.actorId ? (byId.get(row.actorId) ?? null) : null,
        target: row.targetUserId ? (byId.get(row.targetUserId) ?? null) : null,
      })),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / take)),
    };
  }
}
