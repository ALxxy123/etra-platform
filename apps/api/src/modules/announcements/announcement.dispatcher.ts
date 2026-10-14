import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import type {
  Announcement,
  AnnouncementDeliveryStatus,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../database/prisma/prisma.service";
import { MailService } from "../mail/mail.service";
import { webOrigin } from "../mail/mail.templates";
import { LifecycleService } from "../lifecycle/lifecycle.service";
import { announcementEmail } from "./announcement.template";
import {
  AnnouncementScheduleChangedError,
  AnnouncementsService,
  toEmailContent,
} from "./announcements.service";

/** ما يُحجز في كل دورة — ٣٠٠ رسالة في الدقيقة كحدّ أعلى، لا يخنق المزوّد. */
const BATCH = 100;
/** رسائل متوازية داخل الدفعة. */
const CONCURRENCY = 20;
/** عقد الحجز: عاملٌ مات بعده لا يترك الصف عالقاً في «يُرسَل» إلى الأبد. */
const LEASE_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 3;

type Claimed = {
  id: string;
  announcementId: string;
  userId: string | null;
  recipientEmail: string | null;
  recipientName: string | null;
  attempts: number;
};

type Outcome = {
  id: string;
  status: AnnouncementDeliveryStatus;
  lastError: string | null;
  retryAt?: Date;
};

/**
 * مُرسِل بريد الإعلانات ومُجدوِلها.
 *
 * - الحجز بـ`FOR UPDATE SKIP LOCKED`: عاملان (أو نسختان من الخادم) لا يأخذان
 *   الصف نفسه، فلا تصل رسالة مرتين.
 * - الأهلية تُعاد **وقت الإرسال**: من أوقف بريد الإعلانات أو عُطّل حسابه بعد
 *   النشر لا يُراسَل (`SKIPPED`).
 * - خطأٌ ملتبس من المزوّد (مهلة بعد إرسال الطلب) لا يُعاد آلياً: ربما قُبلت
 *   الرسالة، وتكرار بريد تسويقي أسوأ من فقد نسخة واحدة.
 */
@Injectable()
export class AnnouncementDispatcher {
  private readonly logger = new Logger(AnnouncementDispatcher.name);
  private running = false;
  private scheduling = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly lifecycle: LifecycleService,
    private readonly announcements: AnnouncementsService,
  ) {}

  @Cron("*/20 * * * * *", { name: "announcement-outbox" })
  async process(): Promise<number> {
    if (this.running || !this.mail.isConfigured) return 0;
    this.running = true;
    try {
      await this.recoverLeases();
      const claimed = await this.claim();
      if (!claimed.length) return 0;

      const touched = new Set<string>();
      for (const [announcementId, rows] of groupBy(
        claimed,
        (row) => row.announcementId,
      )) {
        touched.add(announcementId);
        await this.dispatchGroup(announcementId, rows);
      }
      await this.refreshCounters([...touched]);
      return claimed.length;
    } catch (error) {
      this.logger.error(`تعذّرت معالجة صندوق بريد الإعلانات: ${String(error)}`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  /** ينشر ما حان موعده. المطالبة الذرّية في `publish` تمنع النشر المزدوج. */
  @Cron(CronExpression.EVERY_MINUTE, { name: "announcement-scheduler" })
  async publishDue(now = new Date()): Promise<number> {
    if (this.scheduling) return 0;
    this.scheduling = true;
    let published = 0;
    try {
      for (const { id, scheduledAt } of await this.announcements.dueScheduled(
        now,
      )) {
        if (!scheduledAt) continue;
        try {
          await this.announcements.publish(id, {}, scheduledAt);
          published += 1;
        } catch (error) {
          if (error instanceof AnnouncementScheduleChangedError) continue;
          /*
           * فشلٌ لا يُصلحه التكرار (البريد غير مضبوط، بلا قناة) يعيد الإعلان
           * مسودّةً بدل محاولةٍ كل دقيقة إلى الأبد — والأدمن يراه في قائمته.
           */
          if (error instanceof BadRequestException) {
            await this.prisma.announcement.updateMany({
              where: { id, isPublished: false, scheduledAt },
              data: { scheduledAt: null },
            });
          }
          // عطل عابر في القاعدة يبقي الموعد للمحاولة التالية.
          this.logger.error(
            `تعذّر نشر الإعلان المجدول ${id}: ${String(error)}`,
          );
        }
      }
    } finally {
      this.scheduling = false;
    }
    return published;
  }

  /** صفٌّ انتهى عقده وهو «يُرسَل» — ربما قُبلت رسالته، فلا يُعاد. */
  private async recoverLeases(): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const where = {
        status: "SENDING" as const,
        nextAttemptAt: { lt: new Date() },
      };
      const expired = await tx.announcementDelivery.findMany({
        where,
        select: { announcementId: true },
        distinct: ["announcementId"],
      });
      if (!expired.length) return;
      await tx.announcementDelivery.updateMany({
        where,
        data: {
          status: "FAILED",
          lastError: "انقطع العامل أثناء الإرسال — ربما وصلت، فلم تُعَد",
        },
      });
      // الحالة والعدّادات تُحفظ معاً، حتى إذا لم تُحجز أي رسالة جديدة بعدها.
      await this.refreshCounters(
        expired.map((row) => row.announcementId),
        tx,
      );
    });
  }

  private claim(): Promise<Claimed[]> {
    return this.prisma.$queryRaw<Claimed[]>`
      UPDATE announcement_deliveries
         SET status = 'SENDING',
             attempts = attempts + 1,
             "nextAttemptAt" = NOW() + (${LEASE_MS} * INTERVAL '1 millisecond'),
             "updatedAt" = NOW()
       WHERE id IN (
         SELECT id FROM announcement_deliveries
          WHERE status = 'PENDING' AND "nextAttemptAt" <= NOW()
          ORDER BY "createdAt", id
          FOR UPDATE SKIP LOCKED
          LIMIT ${BATCH})
      RETURNING id, "announcementId", "userId", "recipientEmail", "recipientName", attempts`;
  }

  private async dispatchGroup(
    announcementId: string,
    rows: Claimed[],
  ): Promise<void> {
    const announcement = await this.prisma.announcement.findUnique({
      where: { id: announcementId },
    });
    // حُذف الإعلان بين الحجز والإرسال — صفوفه حُذفت معه (Cascade).
    if (!announcement) return;

    const userIds = rows.flatMap((row) => (row.userId ? [row.userId] : []));
    const externalRows = rows.filter(
      (row) => !row.userId && row.recipientEmail,
    );
    const external = externalRows.length
      ? await this.announcements.externalAudiencePreview(
          externalRows.map((row) => ({
            email: row.recipientEmail!,
            fullName: row.recipientName ?? "",
          })),
        )
      : null;
    const eligibleEmails = new Set(
      external?.eligible.map((row) => row.email) ?? [],
    );
    const [users, optedOut, card] = await Promise.all([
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
      this.lifecycle.newsOptedOut(userIds),
      this.announcements.featuredCard(announcement.featuredCourseId),
    ]);
    const byId = new Map(users.map((user) => [user.id, user]));

    const outcomes: Outcome[] = [];
    for (let i = 0; i < rows.length; i += CONCURRENCY) {
      const chunk = rows.slice(i, i + CONCURRENCY);
      outcomes.push(
        ...(await Promise.all(
          chunk.map((row) =>
            this.sendOne(
              row,
              row.userId ? byId.get(row.userId) : undefined,
              optedOut,
              announcement,
              card,
              eligibleEmails,
            ),
          ),
        )),
      );
    }

    const now = new Date();
    await Promise.all(
      outcomes.map((outcome) =>
        this.prisma.announcementDelivery.updateMany({
          where: { id: outcome.id, status: "SENDING" },
          data: {
            status: outcome.status,
            lastError: outcome.lastError,
            ...(outcome.status === "SENT" ? { sentAt: now } : {}),
            ...(outcome.retryAt ? { nextAttemptAt: outcome.retryAt } : {}),
          },
        }),
      ),
    );
  }

  private async sendOne(
    row: Claimed,
    user:
      | {
          email: string;
          fullName: string;
          status: string;
          deletedAt: Date | null;
          emailVerifiedAt: Date | null;
        }
      | undefined,
    optedOut: Set<string>,
    announcement: Announcement,
    card: Awaited<ReturnType<AnnouncementsService["featuredCard"]>>,
    eligibleEmails: Set<string>,
  ): Promise<Outcome> {
    const external = !row.userId && Boolean(row.recipientEmail);
    if (external && !eligibleEmails.has(row.recipientEmail!)) {
      return {
        id: row.id,
        status: "SKIPPED",
        lastError: "أوقف المستلم البريد أو سجّل في المنصة",
      };
    }
    if (
      !external &&
      (!user ||
        user.deletedAt ||
        user.status !== "ACTIVE" ||
        !user.emailVerifiedAt)
    ) {
      return {
        id: row.id,
        status: "SKIPPED",
        lastError: "الحساب غير نشط أو البريد غير مؤكَّد",
      };
    }
    if (row.userId && optedOut.has(row.userId)) {
      return {
        id: row.id,
        status: "SKIPPED",
        lastError: "أوقف المستخدم بريد الإعلانات",
      };
    }

    let accepted: boolean;
    try {
      accepted = await this.mail.send(
        announcementEmail({
          to: external ? row.recipientEmail! : user!.email,
          content: toEmailContent(announcement),
          recipientName: external ? row.recipientName : user!.fullName,
          bootcamp: card,
          webOrigin: webOrigin(),
          unsubscribeUrl: external
            ? this.announcements.externalUnsubscribeUrl(row.recipientEmail!)
            : this.lifecycle.unsubscribeUrl(row.userId!, "news"),
        }),
        { throwOnUncertain: true },
      );
    } catch (error) {
      return {
        id: row.id,
        status: "FAILED",
        lastError: `خطأ ملتبس من المزوّد — ربما وصلت، فلم تُعَد: ${String(error).slice(0, 200)}`,
      };
    }
    if (accepted) return { id: row.id, status: "SENT", lastError: null };
    if (row.attempts >= MAX_ATTEMPTS) {
      return {
        id: row.id,
        status: "FAILED",
        lastError: "رفض المزوّد الرسالة بعد استنفاد المحاولات",
      };
    }
    return {
      id: row.id,
      status: "PENDING",
      lastError: `رفض المزوّد المحاولة ${row.attempts}`,
      retryAt: new Date(Date.now() + row.attempts * 2 * 60 * 1000),
    };
  }

  /** العدّادات تُحسب من الصندوق لا تُزاد — فلا تنحرف مع إعادة المحاولة. */
  private async refreshCounters(
    ids: string[],
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    for (const id of ids) {
      const counts = await db.announcementDelivery.groupBy({
        by: ["status"],
        where: { announcementId: id },
        _count: { _all: true },
      });
      const count = (status: AnnouncementDeliveryStatus) =>
        counts.find((row) => row.status === status)?._count._all ?? 0;
      await db.announcement.updateMany({
        where: { id },
        data: {
          emailedCount: count("SENT"),
          emailFailedCount: count("FAILED"),
        },
      });
    }
  }
}

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    groups.set(k, [...(groups.get(k) ?? []), row]);
  }
  return groups;
}
