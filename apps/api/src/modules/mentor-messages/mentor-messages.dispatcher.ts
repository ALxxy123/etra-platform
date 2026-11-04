import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { AnnouncementDeliveryStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { isActiveEnrollment } from '../enrollments/enrollment-active';
import { MailService } from '../mail/mail.service';
import { mentorMessageEmail } from './mentor-message.template';
import { refreshMentorMessageCounters } from './mentor-messages.service';

const BATCH = 100;
const CONCURRENCY = 10;
/** عقد الحجز: عاملٌ مات بعده لا يترك الصف عالقاً في «يُرسَل». */
const LEASE_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 3;

export type ClaimedMentorDelivery = {
  id: string;
  messageId: string;
  userId: string;
  attempts: number;
  nextAttemptAt: Date;
};

type Outcome = {
  id: string;
  status: AnnouncementDeliveryStatus;
  lastError: string | null;
  retryAt?: Date;
};

type Recipient = {
  id: string;
  email: string;
  fullName: string;
  status: string;
  deletedAt: Date | null;
  emailVerifiedAt: Date | null;
};

/**
 * مُرسِل رسائل المرشدين — النمط نفسه في مُرسِل الإعلانات:
 * - الحجز بـ`FOR UPDATE SKIP LOCKED` فلا يأخذ عاملان الصف نفسه.
 * - الأهلية تُعاد **وقت الإرسال**: من استُرد ماله أو عُطّل حسابه بعد الضغط
 *   على «إرسال» لا يُراسَل (`SKIPPED`).
 * - خطأ ملتبس من المزوّد (ربما قُبلت الرسالة) لا يُعاد آلياً.
 */
@Injectable()
export class MentorMessagesDispatcher {
  private readonly logger = new Logger(MentorMessagesDispatcher.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  @Cron('*/15 * * * * *', { name: 'mentor-bootcamp-messages' })
  async process(): Promise<number> {
    if (this.running || !this.mail.isConfigured) return 0;
    this.running = true;
    try {
      await this.recoverLeases();
      const claimed = await this.claim();
      if (!claimed.length) return 0;
      const groups = new Map<string, ClaimedMentorDelivery[]>();
      for (const row of claimed) {
        groups.set(row.messageId, [...(groups.get(row.messageId) ?? []), row]);
      }
      for (const [messageId, rows] of groups) {
        await this.dispatchGroup(messageId, rows);
      }
      return claimed.length;
    } catch (error) {
      this.logger.error(`تعذّرت معالجة رسائل المرشدين: ${String(error)}`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  private async recoverLeases(): Promise<void> {
    const where = { status: 'SENDING' as const, nextAttemptAt: { lt: new Date() } };
    const expired = await this.prisma.mentorBootcampMessageDelivery.findMany({
      where,
      select: { messageId: true },
      distinct: ['messageId'],
    });
    for (const { messageId } of expired) {
      await this.prisma.$transaction(async (tx) => {
        await tx.mentorBootcampMessageDelivery.updateMany({
          where: { ...where, messageId },
          data: {
            status: 'FAILED',
            lastError: 'انقطع العامل أثناء الإرسال — ربما وصلت، فلم تُعَد',
          },
        });
        await refreshMentorMessageCounters(tx, messageId);
      });
    }
  }

  private claim(): Promise<ClaimedMentorDelivery[]> {
    return this.prisma.$queryRaw<ClaimedMentorDelivery[]>`
      UPDATE mentor_bootcamp_message_deliveries
         SET status = 'SENDING',
             attempts = attempts + 1,
             "nextAttemptAt" = date_trunc('milliseconds', NOW()) + (${LEASE_MS} * INTERVAL '1 millisecond'),
             "updatedAt" = NOW()
       WHERE id IN (
         SELECT id FROM mentor_bootcamp_message_deliveries
          WHERE status = 'PENDING' AND "nextAttemptAt" <= NOW()
          ORDER BY "createdAt", id
          FOR UPDATE SKIP LOCKED
          LIMIT ${BATCH})
      RETURNING id, "messageId", "userId", attempts, "nextAttemptAt"`;
  }

  async dispatchGroup(messageId: string, rows: ClaimedMentorDelivery[]): Promise<void> {
    const message = await this.prisma.mentorBootcampMessage.findUnique({
      where: { id: messageId },
      include: {
        mentor: { select: { fullName: true } },
        course: { select: { id: true, title: true } },
      },
    });
    // حُذفت الرسالة بين الحجز والإرسال — صفوفها حُذفت معها (Cascade).
    if (!message) return;

    const userIds = rows.map((row) => row.userId);
    const [users, enrollments] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: userIds } },
        select: {
          id: true,
          email: true,
          fullName: true,
          status: true,
          deletedAt: true,
          emailVerifiedAt: true,
        },
      }),
      this.prisma.enrollment.findMany({
        where: { courseId: message.courseId, studentId: { in: userIds } },
        select: { studentId: true, status: true, deletedAt: true, expiresAt: true },
      }),
    ]);
    const byId = new Map(users.map((user) => [user.id, user]));
    const enrolled = new Set(
      enrollments.filter((row) => isActiveEnrollment(row)).map((row) => row.studentId),
    );

    const outcomes: Outcome[] = [];
    for (let i = 0; i < rows.length; i += CONCURRENCY) {
      const chunk = rows.slice(i, i + CONCURRENCY);
      outcomes.push(
        ...(await Promise.all(
          chunk.map((row) =>
            this.sendOne(row, byId.get(row.userId), enrolled.has(row.userId), {
              mentorName: message.mentor.fullName,
              courseId: message.course.id,
              courseTitle: message.course.title,
              subject: message.subject,
              body: message.body,
            }),
          ),
        )),
      );
    }

    const now = new Date();
    const claims = new Map(rows.map((row) => [row.id, row]));
    await this.prisma.$transaction(async (tx) => {
      await Promise.all(
        outcomes.map((outcome) => {
          const claim = claims.get(outcome.id)!;
          return tx.mentorBootcampMessageDelivery.updateMany({
            // عامل قديم انتهى عقده لا يكتب فوق حجز أحدث.
            where: {
              id: outcome.id,
              status: 'SENDING',
              attempts: claim.attempts,
              nextAttemptAt: claim.nextAttemptAt,
            },
            data: {
              status: outcome.status,
              lastError: outcome.lastError,
              ...(outcome.status === 'SENT' ? { sentAt: now } : {}),
              ...(outcome.retryAt ? { nextAttemptAt: outcome.retryAt } : {}),
            },
          });
        }),
      );
      await refreshMentorMessageCounters(tx, messageId);
    });
  }

  private async sendOne(
    row: ClaimedMentorDelivery,
    user: Recipient | undefined,
    stillEnrolled: boolean,
    content: {
      mentorName: string;
      courseId: string;
      courseTitle: string;
      subject: string;
      body: string;
    },
  ): Promise<Outcome> {
    if (!user || user.deletedAt || user.status !== 'ACTIVE' || !user.emailVerifiedAt) {
      return { id: row.id, status: 'SKIPPED', lastError: 'الحساب غير نشط أو البريد غير مؤكَّد' };
    }
    if (!stillEnrolled) {
      return { id: row.id, status: 'SKIPPED', lastError: 'لم يعد مشتركاً في المعسكر' };
    }

    let accepted: boolean;
    try {
      accepted = await this.mail.send(
        mentorMessageEmail({ to: user.email, recipientName: user.fullName, ...content }),
        { throwOnUncertain: true },
      );
    } catch (error) {
      return {
        id: row.id,
        status: 'FAILED',
        lastError: `خطأ ملتبس من المزوّد — ربما وصلت، فلم تُعَد: ${String(error).slice(0, 200)}`,
      };
    }
    if (accepted) return { id: row.id, status: 'SENT', lastError: null };
    if (row.attempts >= MAX_ATTEMPTS) {
      return { id: row.id, status: 'FAILED', lastError: 'رفض المزوّد الرسالة بعد استنفاد المحاولات' };
    }
    return {
      id: row.id,
      status: 'PENDING',
      lastError: `رفض المزوّد المحاولة ${row.attempts}`,
      retryAt: new Date(Date.now() + row.attempts * 2 * 60 * 1000),
    };
  }
}
