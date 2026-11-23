import { ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { sendNotification, WebPushError } from 'web-push';
import { PrismaService } from '../../database/prisma/prisma.service';
import { webOrigin } from '../mail/mail.templates';
import { buildPushPayload, type PushPayload, testPushPayload } from './push-payload';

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
type VapidSettings = { publicKey: string; privateKey: string; subject: string };
type StoredDevice = { id: string; endpoint: string; p256dh: string; auth: string; updatedAt: Date };
export type PushOutcome = 'sent' | 'gone' | 'failed';

/** ما يُحجز في كل دورة، والمتوازي منه — إعلانٌ لآلاف لا يخنق الخادم. */
const BATCH = 100;
const CONCURRENCY = 10;
/** إشعارٌ لم يُسلَّم خلال ساعة فقد قيمته على شاشة القفل (تذكير جلسة فاتت مثلاً). */
const STALE_MS = 3_600_000;

@Injectable()
export class BrowserPushService {
  private readonly logger = new Logger(BrowserPushService.name);
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  private settings(): VapidSettings | null {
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
      devices: settings ? await this.prisma.browserPushSubscription.count({ where: { userId } }) : 0,
    };
  }

  async add(userId: string, subscription: DeviceSubscription) {
    if (!this.settings()) throw new ServiceUnavailableException('إشعارات الجوال غير مفعّلة على المنصة حاليًا.');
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
        throw new ConflictException('يمكن تفعيل التنبيهات على خمسة أجهزة لكل حساب. أوقفها على جهاز قديم أولاً.');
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

  /**
   * إشعار تجريبي فوري لأجهزة المستخدم نفسه فقط — لا يمرّ بالطابور، والنتيجة
   * تعود للواجهة: «وصل لجهازين، وفشل واحد» بدل انتظارٍ صامت.
   * إن أُرسل `endpoint` اقتصر على ذلك الجهاز (الجهاز الذي ضغط الزر).
   */
  async sendTest(user: { id: string; role: string }, endpoint?: string) {
    const settings = this.settings();
    if (!settings) throw new ServiceUnavailableException('إشعارات الجوال غير مفعّلة على المنصة حاليًا.');
    const devices = await this.prisma.browserPushSubscription.findMany({
      where: { userId: user.id, ...(endpoint ? { endpoint } : {}) }, take: 5,
    });
    const payload = testPushPayload(user.role);
    const outcomes = await Promise.all(devices.map((device) => this.push(device, payload, settings, 60)));
    return {
      devices: devices.length,
      delivered: outcomes.filter((o) => o === 'sent').length,
      removed: outcomes.filter((o) => o === 'gone').length,
      failed: outcomes.filter((o) => o === 'failed').length,
    };
  }

  /** يسلّم جهازاً واحداً. اشتراكٌ انتهى عند المزوّد (404/410) يُحذف. */
  private async push(device: StoredDevice, payload: PushPayload, settings: VapidSettings, ttl = 3600): Promise<PushOutcome> {
    if (!allowedPushEndpoint(device.endpoint)) return 'failed';
    try {
      await sendNotification(
        { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
        JSON.stringify(payload),
        { vapidDetails: settings, timeout: 4500, TTL: ttl, urgency: 'high' },
      );
      return 'sent';
    } catch (error) {
      if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) {
        await this.prisma.browserPushSubscription.deleteMany({ where: { id: device.id, updatedAt: device.updatedAt } });
        return 'gone';
      }
      this.logger.warn(`تعذّر تسليم إشعار جوال؛ الإشعار محفوظ داخل الحساب. ${error instanceof WebPushError ? error.statusCode : ''}`);
      return 'failed';
    }
  }

  @Cron('*/5 * * * * *', { name: 'browser-push', waitForCompletion: true })
  async dispatch(now = new Date()): Promise<number> {
    const settings = this.settings();
    if (!settings) return 0;
    const recent = new Date(now.getTime() - STALE_MS);
    // ما فات وقته، وما لا جهاز لصاحبه — لا شيء يُسلَّم، فيخرج من الفهرس الجزئي.
    await this.prisma.notification.updateMany({
      where: {
        browserPushDueAt: { not: null },
        OR: [{ browserPushDueAt: { lt: recent } }, { user: { browserPushSubscriptions: { none: {} } } }],
      },
      data: { browserPushDueAt: null },
    });
    const due = await this.prisma.notification.findMany({
      where: { browserPushDueAt: { gte: recent, lte: now } },
      orderBy: { browserPushDueAt: 'asc' }, take: BATCH,
      select: {
        id: true, userId: true, title: true, message: true, data: true, dedupeKey: true,
        browserPushDueAt: true, createdAt: true, user: { select: { role: true } },
      },
    });
    const origin = webOrigin();
    let sent = 0;
    for (let i = 0; i < due.length; i += CONCURRENCY) {
      const results = await Promise.all(due.slice(i, i + CONCURRENCY).map(async (row) => {
        // مطالبة ذرّية: نسختان من الخادم لا تُرسلان الإشعار نفسه مرتين.
        const claimed = await this.prisma.notification.updateMany({
          where: { id: row.id, browserPushDueAt: row.browserPushDueAt },
          data: { browserPushDueAt: null },
        });
        if (!claimed.count) return 0;
        const devices = await this.prisma.browserPushSubscription.findMany({
          where: { userId: row.userId, createdAt: { lte: row.createdAt }, user: { status: 'ACTIVE', deletedAt: null } },
          take: 5,
        });
        const payload = buildPushPayload(row, row.user?.role, origin);
        const outcomes = await Promise.all(devices.map((device) => this.push(device, payload, settings)));
        return outcomes.filter((o) => o === 'sent').length;
      }));
      sent += results.reduce((a, b) => a + b, 0);
    }
    return sent;
  }
}
