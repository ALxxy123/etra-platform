import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { GUIDANCE_SESSION_PURPOSE_LABELS } from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { riyadhDateTime } from '../../mail/mail.templates';
import { NotificationsService, type CreateNotificationParams } from '../../notifications/notifications.service';
import { GuidanceAvailabilityService } from '../core/guidance-availability.service';

/** One reminder in the day before a booked session, including diagnosis before plan activation. */
export const SESSION_REMINDER_HOURS = 24;
const BATCH = 200;

/**
 * §41: persist first, then broadcast. The guidance mail relay delivers the same notification
 * through the lifecycle outbox; an unavailable email or realtime provider never changes a booking.
 * The session lock serializes cancellation/rescheduling and independent scheduler instances.
 */
@Injectable()
export class GuidanceSessionRemindersScheduler {
  private readonly logger = new Logger(GuidanceSessionRemindersScheduler.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly availability: GuidanceAvailabilityService,
  ) {}

  @Cron('0 */5 * * * *', { name: 'guidance-session-reminders' })
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const reminded = await this.run(new Date());
      if (reminded) this.logger.log(`ذُكّر ${reminded} طالباً بجلسات الإرشاد`);
    } catch (error) {
      this.logger.error(`تعذّر تذكير جلسات الإرشاد: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }

  /** Returns newly persisted reminders, never the number of attempted duplicate deliveries. */
  async run(now: Date): Promise<number> {
    if (!(await this.availability.isAvailable())) return 0;
    const before = new Date(now.getTime() + SESSION_REMINDER_HOURS * 3_600_000);
    let reminded = 0;
    let after: string | undefined;
    for (;;) {
      // Cursor pagination prevents an already-reminded first page starving later bookings.
      const candidates = await this.prisma.guidanceSession.findMany({
        where: { status: 'BOOKED', startAt: { gt: now, lte: before } },
        orderBy: { id: 'asc' },
        take: BATCH,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        select: { id: true },
      });
      for (const { id } of candidates) {
        // Re-check between candidates as well: a long batch must respect the global stop switch.
        if (!(await this.availability.isAvailable())) return reminded;
        const notice = await this.prisma.$transaction(async (tx): Promise<CreateNotificationParams | null> => {
          const rows = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM guidance_sessions WHERE id = ${id}::uuid FOR UPDATE`;
          if (rows.length === 0) return null;
          const session = await tx.guidanceSession.findFirst({
            where: {
              id,
              status: 'BOOKED',
              startAt: { gt: now, lte: before },
              cancelledAt: null,
              slot: { cancelledAt: null },
              enrollment: {
                status: { in: ['DIAGNOSIS', 'ACTIVE'] },
                cancelledAt: null,
                user: { status: 'ACTIVE', deletedAt: null },
              },
              mentor: {
                status: 'ACTIVE',
                user: { role: 'MENTOR', status: 'ACTIVE', deletedAt: null },
              },
            },
            select: {
              id: true,
              enrollmentId: true,
              mentorId: true,
              slotId: true,
              rescheduleCount: true,
              purpose: true,
              startAt: true,
              endAt: true,
              slot: { select: { startAt: true, endAt: true } },
              enrollment: {
                select: { userId: true, endsAt: true, track: { select: { title: true } } },
              },
            },
          });
          if (!session) return null;
          // A cancelled/stale slot, an expired term or an obsolete mentor assignment is not a reminder.
          if (
            session.slot.startAt.getTime() !== session.startAt.getTime() ||
            session.slot.endAt.getTime() !== session.endAt.getTime() ||
            (session.enrollment.endsAt && session.startAt >= session.enrollment.endsAt)
          ) return null;
          const assignment = await tx.guidanceMentorAssignment.findFirst({
            where: { enrollmentId: session.enrollmentId, mentorId: session.mentorId, status: 'ACTIVE' },
            select: { id: true },
          });
          if (!assignment) return null;
          const data: CreateNotificationParams = {
            userId: session.enrollment.userId,
            type: 'SYSTEM',
            title: `تذكير بجلستك في «${session.enrollment.track.title}»`,
            message: `${GUIDANCE_SESSION_PURPOSE_LABELS[session.purpose]} في ${riyadhDateTime(session.startAt)} بتوقيت الرياض. افتح صفحة جلساتك للاطّلاع على الموعد ورابط الاجتماع.`,
            // Never include meeting credentials or internal mentor notes in the notification/email.
            data: {
              enrollmentId: session.enrollmentId,
              sessionId: session.id,
              slotId: session.slotId,
              rescheduleCount: session.rescheduleCount,
              startsAt: session.startAt.toISOString(),
              url: `/student/guidance/${session.enrollmentId}`,
            },
            dedupeKey: `guidance-session:${session.id}:reminder:${session.slotId}:${session.rescheduleCount}`,
          };
          const result = await tx.notification.createMany({ data: [data], skipDuplicates: true });
          return result.count === 1 ? data : null;
        });
        if (notice) {
          reminded += 1;
          await this.notifications.create(notice).catch((error: unknown) => this.logger.warn(String(error)));
        }
      }
      if (candidates.length < BATCH) break;
      after = candidates[candidates.length - 1]!.id;
    }
    return reminded;
  }
}
