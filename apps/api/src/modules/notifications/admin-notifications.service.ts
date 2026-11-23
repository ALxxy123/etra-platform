import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../database/prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { directNotificationEmail, siteLink } from '../mail/mail.templates';
import { NotificationsService } from './notifications.service';
import { notificationsPath } from './push-payload';

export const MAX_DIRECT_RECIPIENTS = 50;

export const sendDirectNotificationSchema = z.strictObject({
  userIds: z.array(z.string().uuid()).min(1, 'اختر مستلماً واحداً على الأقل')
    .max(MAX_DIRECT_RECIPIENTS, `الحد الأعلى ${MAX_DIRECT_RECIPIENTS} مستلماً — للجميع استخدم الإعلانات`)
    .refine((ids) => new Set(ids).size === ids.length, 'كرّرت مستلماً في القائمة'),
  title: z.string().trim().min(2, 'اكتب عنواناً').max(120),
  message: z.string().trim().min(2, 'اكتب نص الإشعار').max(1000),
  /** مسار داخل المنصة فقط (`/student/...`)، لا رابط خارجي. */
  link: z.string().trim().max(500)
    .regex(/^\/(?!\/)[^\s]*$/, 'الرابط يبدأ بـ / ويكون داخل المنصة')
    .optional(),
  sendEmail: z.boolean().default(false),
});
export type SendDirectNotificationInput = z.infer<typeof sendDirectNotificationSchema>;

/**
 * إشعار من الأدمن لأشخاص بعينهم: داخل المنصة + الجوال (لمن فعّله) + بريد
 * اختياري. الجماعات الكبيرة لها «الإعلانات» بطابورها وإحصاءاتها؛ هذا للمباشر.
 */
@Injectable()
export class AdminNotificationsService {
  private readonly logger = new Logger(AdminNotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
  ) {}

  async send(adminId: string, input: SendDirectNotificationInput) {
    if (input.sendEmail && !this.mail.isConfigured) {
      throw new BadRequestException('البريد غير مضبوط على المنصة — أرسل بلا بريد أو اضبط مزوّد البريد.');
    }
    const users = await this.prisma.user.findMany({
      where: { id: { in: input.userIds }, deletedAt: null, status: 'ACTIVE' },
      select: { id: true, email: true, fullName: true, role: true, emailVerifiedAt: true },
    });
    if (!users.length) throw new BadRequestException('لا يوجد مستلم نشط بين المختارين.');

    const ids = users.map((user) => user.id);
    const notified = await this.notifications.createForUsers(ids, {
      type: 'SYSTEM',
      title: input.title,
      message: input.message,
      data: { kind: 'admin-direct', sentBy: adminId, ...(input.link ? { link: input.link } : {}) },
    });
    const withDevices = (await this.prisma.browserPushSubscription.findMany({
      where: { userId: { in: ids } }, select: { userId: true }, distinct: ['userId'],
    })).length;

    let emailed = 0;
    let emailFailed = 0;
    if (input.sendEmail) {
      for (const user of users) {
        if (!user.email) { emailFailed += 1; continue; }
        try {
          const accepted = await this.mail.send(directNotificationEmail({
            to: user.email,
            fullName: user.fullName,
            title: input.title,
            message: input.message,
            url: siteLink(input.link, notificationsPath(user.role)),
          }));
          if (accepted) emailed += 1; else emailFailed += 1;
        } catch (error) {
          emailFailed += 1;
          this.logger.warn(`تعذّر بريد الإشعار المباشر: ${String(error).slice(0, 160)}`);
        }
      }
    }
    this.logger.log(`إشعار مباشر من ${adminId}: ${notified} مستلم، ${withDevices} بجوال مفعّل، ${emailed} بريد`);
    return {
      recipients: users.length,
      skipped: input.userIds.length - users.length,
      notified,
      withDevices,
      emailed,
      emailFailed,
    };
  }
}
