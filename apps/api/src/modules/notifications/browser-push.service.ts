import { ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { sendNotification, WebPushError } from 'web-push';
import { PrismaService } from '../../database/prisma/prisma.service';

export function allowedPushEndpoint(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash && url.pathname.length > 1 &&
      (['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com', 'web.push.microsoft.com'].includes(url.hostname) ||
        /^[a-z0-9-]+\.push\.apple\.com$/.test(url.hostname) ||
        /^wns[0-9a-z-]*\.notify\.windows\.com$/.test(url.hostname));
  } catch {
    return false;
  }
}

export type DeviceSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };

@Injectable()
export class BrowserPushService {
  private readonly logger = new Logger(BrowserPushService.name);
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  private settings() {
    const publicKey = this.config.get<string>('WEB_PUSH_PUBLIC_KEY')?.trim();
    const privateKey = this.config.get<string>('WEB_PUSH_PRIVATE_KEY')?.trim();
    const subject = this.config.get<string>('WEB_PUSH_SUBJECT')?.trim();
    return publicKey && /^[A-Za-z0-9_-]{87}$/.test(publicKey) &&
      privateKey && /^[A-Za-z0-9_-]{43}$/.test(privateKey) &&
      subject && /^(mailto:|https:\/\/)/.test(subject) ? { publicKey, privateKey, subject } : null;
  }

  async settingsFor(userId: string, endpoint?: string) {
    const settings = this.settings();
    return {
      publicKey: settings?.publicKey ?? null,
      active: endpoint && settings ? Boolean(await this.prisma.browserPushSubscription.findFirst({
        where: { userId, endpoint }, select: { id: true },
      })) : false,
    };
  }

  async add(userId: string, subscription: DeviceSubscription) {
    if (!this.settings()) throw new ServiceUnavailableException('إشعارات المتصفح غير مفعّلة حاليًا.');
    const { endpoint, keys } = subscription;
    await this.prisma.$transaction(async (tx) => {
      const lock = `etra:browser-push:${userId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
      const existing = await tx.browserPushSubscription.findUnique({ where: { endpoint } });
      if (existing && existing.userId !== userId &&
        (existing.p256dh !== keys.p256dh || existing.auth !== keys.auth)) {
        throw new ConflictException('تعذّر ربط هذا المتصفح بالحساب.');
      }
      if (existing?.userId !== userId && await tx.browserPushSubscription.count({ where: { userId } }) >= 5) {
        throw new ConflictException('يمكن تفعيل التنبيهات على خمسة متصفحات لكل حساب.');
      }
      await tx.browserPushSubscription.upsert({
        where: { endpoint }, create: { userId, endpoint, ...keys },
        update: { userId, ...keys, ...(existing?.userId !== userId ? { createdAt: new Date() } : {}) },
      });
    });
    return { active: true };
  }

  async remove(userId: string, endpoint: string) {
    await this.prisma.browserPushSubscription.deleteMany({ where: { userId, endpoint } });
    return { active: false };
  }

  @Cron('*/15 * * * * *', { name: 'browser-push', waitForCompletion: true })
  async dispatch(now = new Date()) {
    const settings = this.settings();
    if (!settings) return;
    const recent = new Date(now.getTime() - 3_600_000);
    await this.prisma.notification.updateMany({
      where: { browserPushDueAt: { lt: recent } }, data: { browserPushDueAt: null },
    });
    const due = await this.prisma.notification.findMany({
      where: { browserPushDueAt: { gte: recent, lte: now } },
      orderBy: { browserPushDueAt: 'asc' }, take: 20,
      select: { id: true, userId: true, browserPushDueAt: true, createdAt: true },
    });
    for (const row of due) {
      const claimed = await this.prisma.notification.updateMany({
        where: { id: row.id, browserPushDueAt: row.browserPushDueAt },
        data: { browserPushDueAt: null },
      });
      if (!claimed.count) continue;
      const devices = await this.prisma.browserPushSubscription.findMany({
        where: { userId: row.userId, createdAt: { lte: row.createdAt }, user: { status: 'ACTIVE', deletedAt: null } },
        take: 5,
      });
      await Promise.all(devices.filter((device) => allowedPushEndpoint(device.endpoint)).map(async (device) => {
        try {
          // The lock screen never receives the learner's identity or notification body.
          await sendNotification(
            { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
            JSON.stringify({ type: 'etra_alert' }),
            { vapidDetails: settings, timeout: 4500, TTL: 3600, topic: 'etra_alert' },
          );
        } catch (error) {
          if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) {
            await this.prisma.browserPushSubscription.deleteMany({ where: { id: device.id, updatedAt: device.updatedAt } });
          } else {
            this.logger.warn('تعذّر تسليم تنبيه متصفح؛ الإشعار محفوظ داخل الحساب.');
          }
        }
      }));
    }
  }
}
