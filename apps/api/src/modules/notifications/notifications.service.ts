import { Injectable, Logger } from '@nestjs/common';
import type { Notification, NotificationType, Prisma } from '@prisma/client';
import { SOCKET_EVENTS } from '@etra/constants';
import type { PaginatedResult } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

export interface CreateNotificationParams {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  data?: Prisma.InputJsonValue;
  dedupeKey?: string;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  /** يحفظ الإشعار في DB ويبثّه فوراً عبر Socket.io */
  async create(params: CreateNotificationParams): Promise<Notification> {
    const data = { ...params };
    const notification = params.dedupeKey
      ? await this.prisma.notification.upsert({
          where: { dedupeKey: params.dedupeKey },
          create: data,
          update: {},
        })
      : await this.prisma.notification.create({ data });
    this.realtime.emitToUser(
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

    const created = await this.prisma.notification.createManyAndReturn({
      data: unique.map((userId) => ({ ...params, userId })),
    });
    for (const notification of created) {
      this.realtime.emitToUser(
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
    const [items, total] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip: (p - 1) * size,
        take: size,
      }),
      this.prisma.notification.count({ where: { userId } }),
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
    const count = await this.prisma.notification.count({
      where: { userId, isRead: false },
    });
    return { count };
  }

  async markRead(userId: string, id: string): Promise<{ success: boolean }> {
    await this.prisma.notification.updateMany({
      where: { id, userId },
      data: { isRead: true, readAt: new Date() },
    });
    return { success: true };
  }

  async markAllRead(userId: string): Promise<{ success: boolean }> {
    await this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { success: true };
  }
}
