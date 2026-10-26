import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { NotificationsService, type CreateNotificationParams } from '../../notifications/notifications.service';
import { GuidanceAvailabilityService } from '../core/guidance-availability.service';
import { assignedMentorUser, lockEnrollment, writeNotices } from '../journey/journey.prisma.repository';
import { GuidanceEntitlementLedger } from '../packages/entitlement-ledger.service';
import { releaseOpenSessionsInTx } from '../sessions/open-sessions';

const DAY = 86_400_000;
/** تذكير الطالب قبل نهاية مدته بهذا القدر. */
export const ENDING_SOON_DAYS = 7;
const BATCH = 200;

const riyadhDay = new Intl.DateTimeFormat('ar-SA', { timeZone: 'Asia/Riyadh', weekday: 'long', day: 'numeric', month: 'long' });

/**
 * نهاية مدة الباقة (AC-13): الاشتراك النشط الذي بلغ نهايته يصير «منتهياً»، وتُلغى جلسته
 * المحجوزة ويعود رصيدها، وتبقى المراحل والتسليمات والتقرير مقروءة. البدء والتسليم والحجز
 * يرفضها الخادم من لحظة النهاية نفسها (لا تنتظر هذه المهمة) — المهمة تثبّت الحالة وتُبلغ.
 *
 * تُعاد بأمان: الحالة تُفحص تحت قفل الاشتراك، ومفاتيح الإشعارات تمنع التكرار.
 */
@Injectable()
export class GuidanceExpiryScheduler {
  private readonly logger = new Logger(GuidanceExpiryScheduler.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: GuidanceEntitlementLedger,
    private readonly notifications: NotificationsService,
    private readonly availability: GuidanceAvailabilityService,
  ) {}

  @Cron('0 */15 * * * *', { name: 'guidance-expiry' })
  async tick(): Promise<void> {
    // مفتاح الإيقاف عام: والإرشاد مطفأ لا تعمل مهامه أيضاً.
    if (this.running || !(await this.availability.isAvailable())) return;
    this.running = true;
    try {
      const result = await this.run(new Date());
      if (result.expired || result.reminded) this.logger.log(`انتهت ${result.expired} اشتراكات، وذُكّر ${result.reminded}`);
    } catch (error) {
      this.logger.error(`تعذّرت مهمة نهاية مدة الإرشاد: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }

  async run(now: Date): Promise<{ expired: number; reminded: number }> {
    return { expired: await this.expire(now), reminded: await this.remindEndingSoon(now) };
  }

  private async broadcast(notices: CreateNotificationParams[]) {
    for (const notice of notices) {
      await this.notifications.create(notice).catch((error: unknown) => this.logger.warn(String(error)));
    }
  }

  private async expire(now: Date): Promise<number> {
    const due = await this.prisma.guidanceEnrollment.findMany({
      where: { status: 'ACTIVE', endsAt: { lte: now } },
      orderBy: { endsAt: 'asc' },
      take: BATCH,
      select: { id: true },
    });
    let expired = 0;
    for (const { id } of due) {
      const notices = await this.prisma.$transaction(async (tx) => {
        const enrollment = await lockEnrollment(tx, id);
        // أُعيد الفحص تحت القفل: ربما أتمّ الطالب (COMPLETED) أو استُرد اشتراكه بين القراءة والقفل.
        if (!enrollment || enrollment.status !== 'ACTIVE') return null;
        const detail = await tx.guidanceEnrollment.findUniqueOrThrow({
          where: { id },
          select: { endsAt: true, track: { select: { title: true } }, user: { select: { fullName: true } } },
        });
        if (!detail.endsAt || detail.endsAt > now) return null;
        await tx.guidanceEnrollment.update({ where: { id }, data: { status: 'EXPIRED' } });
        const released = await releaseOpenSessionsInTx(tx, this.ledger, { enrollmentId: id, reason: 'انتهت مدة الباقة' });
        const mentorUserId = await assignedMentorUser(tx, id);
        const list: CreateNotificationParams[] = [
          {
            userId: enrollment.userId,
            type: 'SYSTEM',
            title: `انتهت مدة باقتك في «${detail.track.title}»`,
            message: `توقّف البدء والتسليم وحجز الجلسات${released > 0 ? '، وأُلغيت جلستك المحجوزة' : ''}. مراحلك وتسليماتك وتقريرك محفوظة لك.`,
            data: { enrollmentId: id },
            dedupeKey: `guidance-enrollment:${id}:expired`,
          },
        ];
        if (mentorUserId) {
          list.push({
            userId: mentorUserId,
            type: 'SYSTEM',
            title: `انتهت مدة باقة ${detail.user.fullName}`,
            message: 'إن كان استوفى شروط التخرج داخل مدته فسجّل تقييمه الختامي لتصدر شهادته.',
            data: { enrollmentId: id },
            dedupeKey: `guidance-enrollment:${id}:expired:${mentorUserId}`,
          });
        }
        return writeNotices(tx, list);
      });
      if (notices) {
        expired += 1;
        await this.broadcast(notices);
      }
    }
    return expired;
  }

  /** تذكير واحد قبل النهاية بأسبوع — الطالب يعرف ما بقي له قبل أن يتوقّف. */
  private async remindEndingSoon(now: Date): Promise<number> {
    const soon = await this.prisma.guidanceEnrollment.findMany({
      where: { status: 'ACTIVE', endsAt: { gt: now, lte: new Date(now.getTime() + ENDING_SOON_DAYS * DAY) } },
      take: BATCH,
      select: { id: true, userId: true, endsAt: true, track: { select: { title: true } } },
    });
    if (soon.length === 0) return 0;
    const key = (id: string) => `guidance-enrollment:${id}:ending-soon`;
    const sent = new Set(
      (await this.prisma.notification.findMany({ where: { dedupeKey: { in: soon.map((e) => key(e.id)) } }, select: { dedupeKey: true } })).map(
        (n) => n.dedupeKey,
      ),
    );
    const fresh = soon.filter((e) => !sent.has(key(e.id)));
    await this.broadcast(
      fresh.map((e) => ({
        userId: e.userId,
        type: 'SYSTEM' as const,
        title: `تنتهي مدة باقتك في «${e.track.title}» قريباً`,
        message: `آخر يوم ${riyadhDay.format(e.endsAt!)}. بعده يتوقّف البدء والتسليم وحجز الجلسات — رتّب ما بقي مع مرشدك.`,
        data: { enrollmentId: e.id },
        dedupeKey: key(e.id),
      })),
    );
    return fresh.length;
  }
}
