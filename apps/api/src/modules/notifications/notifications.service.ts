import { Injectable, Logger, Optional } from '@nestjs/common';
import type { Notification, NotificationType, Prisma } from '@prisma/client';
import { SOCKET_EVENTS } from '@etra/constants';
import type { PaginatedResult } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { GuidanceAccessService } from '../guidance/core/guidance-access.service';
import { GuidanceAvailabilityService } from '../guidance/core/guidance-availability.service';

export interface CreateNotificationParams {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  data?: Prisma.InputJsonValue;
  dedupeKey?: string;
  browserPushDueAt?: Date;
  /**
   * إشعار الجوال (Web Push) لمن فعّله على أجهزته. الافتراضي نعم: كل إشعار
   * داخل المنصة يصل الجوال كما في تطبيقات الجوال. `false` يبقيه داخل الحساب.
   */
  push?: boolean;
}

/** يحوّل خيار `push` إلى موعد التسليم الذي يقرؤه `BrowserPushService`. */
export function withPushSchedule<T extends { push?: boolean; browserPushDueAt?: Date }>(
  params: T,
): Omit<T, 'push'> & { browserPushDueAt: Date | null } {
  const { push = true, ...rest } = params;
  return { ...rest, browserPushDueAt: push ? (rest.browserPushDueAt ?? new Date()) : null };
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    @Optional() private readonly guidanceAccess?: GuidanceAccessService,
    @Optional() private readonly guidanceAvailability?: GuidanceAvailabilityService,
  ) {}

  /** يحفظ الإشعار في DB ويبثّه فوراً عبر Socket.io */
  async create(params: CreateNotificationParams): Promise<Notification> {
    const data = withPushSchedule(params);
    const notification = params.dedupeKey
      ? await this.prisma.notification.upsert({
          where: { dedupeKey: params.dedupeKey },
          create: data,
          update: {},
        })
      : await this.prisma.notification.create({ data });
    if (await this.canEmit(notification)) this.realtime.emitToUser(
      params.userId,
      SOCKET_EVENTS.NOTIFICATION_NEW,
      notification,
    );
    return notification;
  }

  /**
   * إشعار جماعة بنصٍّ واحد — **كتابة واحدة مهما بلغ عددهم**.
   *
   * `create` في حلقة (ولو داخل `Promise.all`) يرسل صفّاً لكل مستلم: جلسة
   * معسكر فيها مئتا طالب = مئتا `INSERT` بمئتي معاملة. و`Promise.all` يجعلها
   * متوازية لا أقلّ — بل يفتح مئتي اتصال دفعةً واحدة فيخنق بركة الاتصالات.
   *
   * البثّ اللحظي يبقى فردياً لأنه في الذاكرة لا في القاعدة، و
   * `createManyAndReturn` تعيد الصفوف المُنشأة فيصل المستلم نفس الحمولة
   * التي كانت تصله من `create`.
   *
   * المكرّرون يُسقطون: نفس المستلم مرّتين في القائمة إشعارٌ مضاعف بلا معنى.
   */
  async createForUsers(
    userIds: string[],
    params: Omit<CreateNotificationParams, 'userId' | 'dedupeKey'>,
  ): Promise<number> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return 0;

    const scheduled = withPushSchedule(params);
    const created = await this.prisma.notification.createManyAndReturn({
      data: unique.map((userId) => ({ ...scheduled, userId })),
    });
    for (const notification of created) {
      if (await this.canEmit(notification)) this.realtime.emitToUser(
        notification.userId,
        SOCKET_EVENTS.NOTIFICATION_NEW,
        notification,
      );
    }
    return created.length;
  }

  /**
   * إشعار كل مدير نشط — لأحداث التشغيل التي لا صاحب لها.
   *
   * لا يرمي: يُنادى من مسارات لا يجوز أن تفشل بسببه (تسوية دفعة مثلاً، حيث
   * المال أُخذ فعلاً وفشل الإشعار أهون من فشل منح الوصول).
   */
  async notifyAdmins(
    params: Omit<CreateNotificationParams, 'userId'>,
  ): Promise<void> {
    try {
      const admins = await this.prisma.user.findMany({
        where: { role: 'ADMIN', deletedAt: null, status: { not: 'SUSPENDED' } },
        select: { id: true },
      });
      await Promise.all(
        admins.map((admin) =>
          this.create({
            ...params,
            userId: admin.id,
            dedupeKey: params.dedupeKey
              ? `${params.dedupeKey}:${admin.id}`
              : undefined,
          }),
        ),
      );
    } catch (error) {
      this.logger.error(`تعذّر إشعار المديرين: ${String(error)}`);
    }
  }

  async listForUser(
    userId: string,
    page = 1,
    pageSize = 20,
  ): Promise<PaginatedResult<Notification>> {
    const p = Math.max(1, page);
    const size = Math.min(100, Math.max(1, pageSize));
    const visible = await this.visibilityWhere(userId);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where: { userId, ...visible },
        orderBy: { createdAt: 'desc' },
        skip: (p - 1) * size,
        take: size,
      }),
      this.prisma.notification.count({ where: { userId, ...visible } }),
    ]);
    return {
      items,
      total,
      page: p,
      pageSize: size,
      totalPages: Math.ceil(total / size),
    };
  }

  async unreadCount(userId: string): Promise<{ count: number }> {
    const visible = await this.visibilityWhere(userId);
    const count = await this.prisma.notification.count({
      where: { userId, isRead: false, ...visible },
    });
    return { count };
  }

  async markRead(userId: string, id: string): Promise<{ success: boolean }> {
    const visible = await this.visibilityWhere(userId);
    await this.prisma.notification.updateMany({
      where: { id, userId, ...visible },
      data: { isRead: true, readAt: new Date() },
    });
    return { success: true };
  }

  async markAllRead(userId: string): Promise<{ success: boolean }> {
    const visible = await this.visibilityWhere(userId);
    await this.prisma.notification.updateMany({
      where: { userId, isRead: false, ...visible },
      data: { isRead: true, readAt: new Date() },
    });
    return { success: true };
  }

  private async canEmit(notification: Notification): Promise<boolean> {
    if (!notification.dedupeKey?.startsWith('guidance-') && !notification.dedupeKey?.startsWith('lab-submitted:')) return true;
    if (!this.guidanceAccess) return false;
    return !!(await this.prisma.notification.findFirst({ where: { id: notification.id, userId: notification.userId, ...(await this.visibilityWhere(notification.userId)) }, select: { id: true } }));
  }

  /** Filter in SQL before pagination AND count; revoked notices remain stored but cannot leak via sockets/history. */
  private async visibilityWhere(userId: string): Promise<Prisma.NotificationWhereInput> {
    const ordinary: Prisma.NotificationWhereInput[] = [{ dedupeKey: null }, { AND: [{ NOT: { dedupeKey: { startsWith: 'guidance-' } } }, { NOT: { dedupeKey: { startsWith: 'lab-submitted:' } } }] }];
    if (!this.guidanceAccess) return { OR: ordinary };
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (user?.role === 'ADMIN') return {};
    if (!user || !(await this.guidanceAvailability?.isAvailable())) return { OR: ordinary };
    const actor = { id: userId, role: user.role };
    const ids = await this.guidanceAccess.activeEnrollmentIds(actor);
    const trackIds = await this.guidanceAccess.visibleTrackIds(actor);
    const scoped: Prisma.NotificationWhereInput[] = ids.map(id => ({ data: { path: ['enrollmentId'], equals: id } }));
    scoped.push(...trackIds.map(id => ({ AND: [{ dedupeKey: { startsWith: 'guidance-waitlist:' } }, { data: { path: ['trackId'], equals: id } }] })));
    // Intro is account-level and precedes enrollment. Unknown legacy Guidance contexts fail closed.
    if (trackIds.length) scoped.push({ dedupeKey: { startsWith: 'guidance-intro:' } });
    // Do not place an empty OR inside AND: Prisma normalizes empty nested filters,
    // which can leave only the prefix condition and reveal every revoked notice.
    const visible: Prisma.NotificationWhereInput[] = [...ordinary];
    if (scoped.length) visible.push({ AND: [{ dedupeKey: { startsWith: 'guidance-' } }, { OR: scoped }] });
    // Historical lab submission notices carried no enrollmentId. Resolve their immutable
    // attempt binding, never treat this known private prefix as an ordinary platform notice.
    if (ids.length) {
      const attempts = await this.prisma.guidanceLabAttempt.findMany({ where: { enrollmentId: { in: ids } }, select: { id: true } });
      if (attempts.length) visible.push({ dedupeKey: { in: attempts.map(attempt => `lab-submitted:${attempt.id}`) } });
    }
    return { OR: visible };
  }
}
