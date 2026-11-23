import {
  externalRecipients,
  externalUnsubscribeToken,
  verifyExternalUnsubscribeToken,
  type ExternalRecipient,
} from "./external-marketing";
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Announcement, AnnouncementDeliveryStatus, Prisma, Role } from "@prisma/client";
import { ANNOUNCEMENT_AUDIENCE, ROLES } from "@etra/constants";
import type {
  AnnouncementAudiencePreviewInput,
  CreateAnnouncementInput,
  PublishAnnouncementInput,
  UpdateAnnouncementInput,
} from "@etra/validators";
import { PrismaService } from "../../database/prisma/prisma.service";
import { resolveCspHosts } from "../../config/security-headers";
import { MailService } from "../mail/mail.service";
import { webOrigin } from "../mail/mail.templates";
import { LifecycleService } from "../lifecycle/lifecycle.service";
import { BootcampsService } from "../courses/bootcamps.service";
import { activeEnrollmentWhere } from "../enrollments/enrollment-active";
import {
  announcementEmail,
  type AnnouncementEmailContent,
  type FeaturedBootcampCard,
} from "./announcement.template";
import type {
  AnnouncementDeliveriesQueryDto,
  RetryAnnouncementDeliveriesDto,
} from "./dto/announcement.dto";

/** مدة رابط المعاينة — تكفي جلسة تحرير، ولا يبقى الرابط صالحاً إن تسرّب. */
const PREVIEW_TTL_MS = 30 * 60 * 1000;
/** أبعد موعد جدولة — إعلان بعد ثلاثة أشهر يُنسى ويُرسل بمحتوى قديم. */
const MAX_SCHEDULE_AHEAD_MS = 90 * 24 * 60 * 60 * 1000;
/** أقرب موعد جدولة — ما هو أقرب من دقيقتين إرسال فوري فليُرسل الآن. */
const MIN_SCHEDULE_AHEAD_MS = 2 * 60 * 1000;

/** التقط المجدول موعداً استُبدل أو أُلغي؛ ليست محاولة إرسال فاشلة. */
export class AnnouncementScheduleChangedError extends Error {}

export type AnnouncementTarget = Pick<
  Announcement,
  "audience" | "featuredCourseId" | "excludeEnrolled"
>;

type Recipient = {
  id: string;
  email: string;
  fullName: string;
  emailVerifiedAt: Date | null;
};

/** حالة الإعلان كما تعرضها لوحة الأدمن — مشتقّة لا مخزّنة. */
export type AnnouncementState =
  "DRAFT" | "SCHEDULED" | "SENDING" | "SENT" | "EXPIRED";

export function announcementState(
  a: Pick<
    Announcement,
    | "isPublished"
    | "scheduledAt"
    | "expiresAt"
    | "emailQueuedCount"
    | "emailedCount"
    | "emailFailedCount"
  > & { pendingDeliveries?: number },
  now = new Date(),
): AnnouncementState {
  if (!a.isPublished) return a.scheduledAt ? "SCHEDULED" : "DRAFT";
  if ((a.pendingDeliveries ?? 0) > 0) return "SENDING";
  if (a.expiresAt && a.expiresAt <= now) return "EXPIRED";
  return "SENT";
}

@Injectable()
export class AnnouncementsService {
  private readonly logger = new Logger(AnnouncementsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
    private readonly lifecycle: LifecycleService,
    private readonly bootcamps: BootcampsService,
  ) {}

  // ─────────────────────────────── للمستخدمين ───────────────────────────────

  /**
   * إعلانات سارية تخصّ دور المستخدم الحالي. حملة بريدية بلا قناة «داخل
   * المنصة» لا تظهر شريطاً — الأدمن اختار ألّا تظهر.
   */
  activeFor(role: string) {
    const now = new Date();
    return this.prisma.announcement.findMany({
      where: {
        isPublished: true,
        notifyInApp: true,
        publishedAt: { lte: now },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        audience: { in: audiencesForRole(role) },
      },
      orderBy: { publishedAt: "desc" },
      take: 20,
      select: {
        id: true,
        title: true,
        body: true,
        imageUrls: true,
        ctaLabel: true,
        ctaUrl: true,
        publishedAt: true,
        expiresAt: true,
      },
    });
  }

  // ────────────────────────────── إدارة الأدمن ──────────────────────────────

  async listForAdmin() {
    const rows = await this.prisma.announcement.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        createdBy: { select: { fullName: true } },
        featuredCourse: { select: { id: true, title: true, slug: true } },
      },
    });
    const pending = await this.pendingDeliveries(rows.map((row) => row.id));
    const now = new Date();
    return rows.map((row) => {
      const pendingDeliveries = pending.get(row.id) ?? 0;
      return {
        ...row,
        externalRecipients: undefined,
        externalRecipientCount: Array.isArray(row.externalRecipients)
          ? row.externalRecipients.length : 0,
        pendingDeliveries,
        state: announcementState({ ...row, pendingDeliveries }, now),
      };
    });
  }

  async getForAdmin(id: string) {
    const row = await this.prisma.announcement.findUnique({
      where: { id },
      include: {
        createdBy: { select: { fullName: true } },
        featuredCourse: { select: { id: true, title: true, slug: true } },
      },
    });
    if (!row) throw new NotFoundException("الإعلان غير موجود");
    const pendingDeliveries = (await this.pendingDeliveries([id])).get(id) ?? 0;
    return {
      ...row,
      pendingDeliveries,
      state: announcementState({ ...row, pendingDeliveries }),
    };
  }

  /** صفوف الجمهور الذي دخل صندوق الإرسال فعلياً؛ البحث يشمل الحسابات والعناوين الخارجية. */
  async deliveriesForAdmin(id: string, query: AnnouncementDeliveriesQueryDto) {
    const exists = await this.prisma.announcement.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw new NotFoundException("الإعلان غير موجود");
    const pageSize = 50;
    const where: Prisma.AnnouncementDeliveryWhereInput = {
      announcementId: id,
      ...(query.status === "ALL" ? {} : { status: query.status }),
      ...(query.search ? {
        OR: [
          { recipientEmail: { contains: query.search, mode: "insensitive" } },
          { recipientName: { contains: query.search, mode: "insensitive" } },
          { user: { email: { contains: query.search, mode: "insensitive" } } },
          { user: { fullName: { contains: query.search, mode: "insensitive" } } },
        ],
      } : {}),
    };
    return this.prisma.$transaction(async (tx) => {
      const [rows, total, grouped] = await Promise.all([
        tx.announcementDelivery.findMany({
          where,
          skip: (query.page - 1) * pageSize,
          take: pageSize,
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          select: {
            id: true, recipientEmail: true, recipientName: true,
            user: { select: { email: true, fullName: true } },
            status: true, attempts: true, lastError: true, sentAt: true, updatedAt: true,
          },
        }),
        tx.announcementDelivery.count({ where }),
        tx.announcementDelivery.groupBy({
          by: ["status"], where: { announcementId: id }, _count: { _all: true },
        }),
      ]);
      const counts: Record<AnnouncementDeliveryStatus, number> = {
        FAILED: 0, PENDING: 0, SENDING: 0, SENT: 0, SKIPPED: 0,
      };
      for (const row of grouped) counts[row.status] = row._count._all;
      return {
        items: rows.map(({ recipientEmail, recipientName, user, ...row }) => ({
          ...row, email: recipientEmail ?? user?.email ?? null,
          name: recipientName ?? user?.fullName ?? null,
        })),
        total, page: query.page, pageSize, counts,
      };
    }, { isolationLevel: "RepeatableRead" });
  }

  /** يعيد الصفوف المتعذرة وحدها؛ العامل يعيد فحص الموافقة والأهلية قبل الإرسال. */
  async retryDeliveries(id: string, input: RetryAnnouncementDeliveriesDto) {
    this.assertMailConfigured();
    return this.prisma.$transaction(async (tx) => {
      await lockAnnouncementDeliveries(tx, id);
      const announcement = await tx.announcement.findUnique({
        where: { id }, select: { id: true, isPublished: true, sendEmail: true },
      });
      if (!announcement) throw new NotFoundException("الإعلان غير موجود");
      if (!announcement.isPublished || !announcement.sendEmail) {
        throw new BadRequestException("إعادة المحاولة متاحة للإعلانات البريدية المنشورة فقط");
      }
      const result = await tx.announcementDelivery.updateMany({
        where: {
          announcementId: id,
          status: "FAILED",
          ...(input.deliveryIds ? { id: { in: input.deliveryIds } } : {}),
        },
        // يحتفظ بسبب التعذر حتى تُسجَّل نتيجة المحاولة الجديدة.
        data: { status: "PENDING", attempts: 0, nextAttemptAt: new Date() },
      });
      await refreshAnnouncementDeliveryCounters(tx, id);
      return { queued: result.count };
    });
  }

  async create(input: CreateAnnouncementInput, createdById?: string) {
    const { publish, ...content } = input;
    this.assertExternalChannels(content);
    await this.assertContent(content);
    const announcement = await this.prisma.announcement.create({
      data: {
        ...content,
        ctaLabel: content.ctaLabel ?? null,
        ctaUrl: content.ctaUrl ?? null,
        featuredCourseId: content.featuredCourseId ?? null,
        createdById,
      },
    });

    if (!publish) return announcement;
    return this.publish(announcement.id, {});
  }

  /**
   * التعديل للمسودّة والمجدول فقط. المنشور وصل الناس فعلاً — تعديله يجعل
   * الشريط يقول غير ما قاله البريد. يُنهى عرضه أو يُنسخ إلى مسودّة جديدة.
   */
  async update(id: string, input: UpdateAnnouncementInput) {
    const current = await this.getOrThrow(id);
    if (current.isPublished) {
      throw new BadRequestException(
        "لا يُعدَّل إعلان منشور — انسخه إلى مسودّة جديدة أو أنهِ عرضه",
      );
    }
    const merged = { ...current, ...input };
    this.assertExternalChannels(merged);
    if (Boolean(merged.ctaLabel) !== Boolean(merged.ctaUrl)) {
      throw new BadRequestException("زرّ الدعوة يحتاج نصّاً ورابطاً معاً");
    }
    await this.assertContent(input);
    if (current.scheduledAt && merged.sendEmail) this.assertMailConfigured();
    const changed = await this.prisma.announcement.updateMany({
      where: { id, isPublished: false, updatedAt: current.updatedAt },
      data: input as Prisma.AnnouncementUpdateManyMutationInput,
    });
    if (!changed.count)
      throw new BadRequestException("تغيّرت المسودة؛ أعد تحميلها قبل التعديل");
    return this.getOrThrow(id);
  }

  async remove(id: string): Promise<{ deleted: true }> {
    await this.getOrThrow(id);
    // الحذف يوقف ما لم يُرسل بعد: صفوف الصندوق تُحذف معه (Cascade).
    await this.prisma.announcement.delete({ where: { id } });
    return { deleted: true };
  }

  /** نسخة مسودّة من إعلان — لإعادة حملة ناجحة أو تصحيح منشور. */
  async duplicate(id: string, createdById?: string) {
    const source = await this.getOrThrow(id);
    return this.prisma.announcement.create({
      data: {
        title: source.title,
        body: source.body,
        audience: source.audience,
        externalAudience: source.externalAudience,
        externalRecipients: source.externalRecipients as Prisma.InputJsonValue,
        notifyInApp: source.notifyInApp,
        sendEmail: source.sendEmail,
        imageUrls: source.imageUrls,
        ctaLabel: source.ctaLabel,
        ctaUrl: source.ctaUrl,
        emailSubject: source.emailSubject,
        preheader: source.preheader,
        personalize: source.personalize,
        featuredCourseId: source.featuredCourseId,
        excludeEnrolled: source.excludeEnrolled,
        createdById,
      },
    });
  }

  /** يُخفي شريط إعلان منشور الآن — البريد المرسَل لا يُسترجع. */
  async endDisplay(id: string) {
    const current = await this.getOrThrow(id);
    if (!current.isPublished) {
      throw new BadRequestException("الإعلان لم يُنشر بعد");
    }
    return this.prisma.announcement.update({
      where: { id },
      data: { expiresAt: new Date() },
    });
  }

  async schedule(id: string, at: Date) {
    const current = await this.getOrThrow(id);
    if (current.isPublished)
      throw new BadRequestException("الإعلان منشور مسبقاً");
    const ahead = at.getTime() - Date.now();
    if (ahead < MIN_SCHEDULE_AHEAD_MS) {
      throw new BadRequestException(
        "اختر موعداً بعد دقيقتين على الأقل — أو أرسل الآن",
      );
    }
    if (ahead > MAX_SCHEDULE_AHEAD_MS) {
      throw new BadRequestException("أبعد موعد للجدولة ٩٠ يوماً");
    }
    this.assertChannels(current);
    await this.assertExternalReady(current);
    if (current.sendEmail) this.assertMailConfigured();
    const scheduled = await this.prisma.announcement.updateMany({
      where: { id, isPublished: false },
      data: { scheduledAt: at },
    });
    if (!scheduled.count) throw new BadRequestException("الإعلان منشور مسبقاً");
    return this.getOrThrow(id);
  }

  async unschedule(id: string) {
    const current = await this.getOrThrow(id);
    if (current.isPublished)
      throw new BadRequestException("الإعلان منشور مسبقاً");
    const cancelled = await this.prisma.announcement.updateMany({
      where: { id, isPublished: false },
      data: { scheduledAt: null },
    });
    if (!cancelled.count) throw new BadRequestException("الإعلان منشور مسبقاً");
    return this.getOrThrow(id);
  }

  /**
   * النشر: إشعار داخل المنصة لكل الجمهور، ورسائل البريد إلى صندوق الإرسال.
   *
   * كل ذلك في معاملة واحدة تبدأ بمطالبة ذرّية (`isPublished: false → true`):
   * نقرتان متتاليتان أو مُجدوِل مع نقرة يدوية لا تنشران مرتين، وفشلٌ في
   * منتصفه لا يترك إعلاناً «منشوراً» بلا إشعارات. البريد نفسه لا يُرسل هنا —
   * `AnnouncementDispatcher` يرسله على دفعات ويستأنف بعد أي انقطاع.
   */
  async publish(
    id: string,
    input: PublishAnnouncementInput,
    expectedSchedule?: Date,
  ): Promise<Announcement> {
    const announcement = await this.getOrThrow(id);
    if (
      expectedSchedule &&
      (announcement.isPublished ||
        announcement.scheduledAt?.getTime() !== expectedSchedule.getTime())
    ) {
      throw new AnnouncementScheduleChangedError();
    }
    if (announcement.isPublished) {
      throw new BadRequestException("الإعلان منشور مسبقاً");
    }
    const sendEmail = input.sendEmail ?? announcement.sendEmail;
    this.assertChannels({ ...announcement, sendEmail });
    await this.assertExternalReady({ ...announcement, sendEmail });
    if (sendEmail) this.assertMailConfigured();

    const recipients = announcement.externalAudience
      ? []
      : await this.resolveRecipients(announcement);
    const external = announcement.externalAudience
      ? await this.externalAudiencePreview(
          externalRecipients(announcement.externalRecipients),
        )
      : null;
    const mailable = sendEmail ? await this.mailable(recipients) : [];
    const externalMailable = external?.eligible ?? [];

    const published = await this.prisma.$transaction(
      async (tx) => {
        const claimed = await tx.announcement.updateMany({
          // يُعاد فحص الموعد في الكتابة نفسها، لا في قراءة تسبق تجهيز الجمهور.
          where: {
            id,
            isPublished: false,
            updatedAt: announcement.updatedAt,
            ...(expectedSchedule ? { scheduledAt: expectedSchedule } : {}),
          },
          data: {
            isPublished: true,
            publishedAt: new Date(),
            scheduledAt: null,
            sendEmail,
          },
        });
        if (claimed.count === 0) {
          if (expectedSchedule) throw new AnnouncementScheduleChangedError();
          throw new BadRequestException("الإعلان منشور مسبقاً");
        }

        // createMany بدل الخدمة: البثّ قد يشمل آلاف المستخدمين، وإدراج صف صف
        // مع بثّ لحظي لكلٍّ منهم يخنق القاعدة والسوكِت معاً.
        if (announcement.notifyInApp && recipients.length > 0) {
          // الإشعار داخل المنصة يصل الجوال أيضاً لمن فعّل إشعاراته — مُرسِل
          // الجوال يأخذها من الطابور على دفعات، ويُسقط من لا جهاز له فوراً.
          const browserPushDueAt = new Date();
          await tx.notification.createMany({
            data: recipients.map((user) => ({
              browserPushDueAt,
              userId: user.id,
              type: "SYSTEM" as const,
              title: announcement.title,
              message: announcement.body.replace(/\*\*/g, "").slice(0, 500),
              data: {
                announcementId: announcement.id,
                ...(announcement.ctaUrl ? { link: announcement.ctaUrl } : {}),
              },
            })),
          });
        }
        if (mailable.length > 0) {
          await tx.announcementDelivery.createMany({
            data: mailable.map((user) => ({
              announcementId: id,
              userId: user.id,
            })),
            skipDuplicates: true,
          });
        }
        if (externalMailable.length) {
          await tx.announcementDelivery.createMany({
            data: externalMailable.map((recipient) => ({
              announcementId: id,
              recipientEmail: recipient.email,
              recipientName: recipient.fullName,
            })),
            skipDuplicates: true,
          });
        }
        return tx.announcement.update({
          where: { id },
          data: {
            notifiedCount: announcement.notifyInApp ? recipients.length : 0,
            emailQueuedCount: mailable.length + externalMailable.length,
          },
        });
      },
      { timeout: 60_000 },
    );

    this.logger.log(
      `نُشر الإعلان ${id}: ${published.notifiedCount} إشعار، ${published.emailQueuedCount} بريد في صندوق الإرسال`,
    );
    return published;
  }

  /**
   * من سيصلهم الإعلان — لنافذة التأكيد قبل الإرسال ولعدّاد المحرّر.
   * الأرقام نفسها التي سيستعملها النشر، لا تقدير.
   */
  async audiencePreview(input: AnnouncementAudiencePreviewInput) {
    if (input.externalAudience) {
      const { eligible, optedOut, registered } =
        await this.externalAudiencePreview(input.externalRecipients);
      return {
        recipients: input.externalRecipients.length,
        emailable: eligible.length,
        optedOut,
        registered,
        unverified: 0,
        mailConfigured: this.mail.isConfigured,
      };
    }
    const recipients = await this.resolveRecipients({
      audience: input.audience,
      featuredCourseId: input.featuredCourseId ?? null,
      excludeEnrolled: input.excludeEnrolled,
    });
    const optedOut = await this.lifecycle.newsOptedOut(
      recipients.map((user) => user.id),
    );
    const unverified = recipients.filter(
      (user) => !user.emailVerifiedAt,
    ).length;
    const emailable = recipients.filter(
      (user) => user.emailVerifiedAt && !optedOut.has(user.id),
    ).length;
    return {
      recipients: recipients.length,
      emailable,
      optedOut: optedOut.size,
      unverified,
      mailConfigured: this.mail.isConfigured,
    };
  }

  /**
   * إرسال تجربة: النسخة نفسها التي ستصل الناس، إلى بريد الأدمن أو عناوين
   * يحدّدها (≤ ٥). الموضوع يبدأ بـ«[تجربة]».
   *
   * `lastTestSentAt` لا يُختم إلا إن قبل المزوّد كل الرسائل — تجربة لم تصل
   * ليست تجربة، ونافذة التأكيد تحذّر بناءً عليه.
   */
  async sendTest(
    id: string,
    admin: { id: string; email: string; fullName?: string | null },
    emails?: string[],
  ) {
    this.assertMailConfigured();
    const announcement = await this.getOrThrow(id);
    const card = await this.featuredCard(announcement.featuredCourseId);
    const targets = emails?.length ? [...new Set(emails)] : [admin.email];

    const results = await Promise.all(
      targets.map(async (to) => {
        const accepted = await this.mail
          .send(
            announcementEmail({
              to,
              content: toEmailContent(announcement),
              recipientName: admin.fullName,
              bootcamp: card,
              webOrigin: webOrigin(),
              // رابط تفضيلات لا رابط إيقاف موقّع: نقرة زميلٍ على بريد
              // التجربة لا يجب أن توقف بريد الأدمن نفسه.
              unsubscribeUrl: `${webOrigin()}/student/email-preferences`,
              test: true,
            }),
          )
          .catch(() => false);
        return { to, accepted };
      }),
    );

    const failed = results.filter((row) => !row.accepted).map((row) => row.to);
    if (failed.length === 0) {
      const now = new Date();
      await this.prisma.announcement.update({
        where: { id },
        // الختمان بالقيمة نفسها صراحةً: «عُدّل بعد التجربة؟» = `updatedAt >
        // lastTestSentAt`، وختمٌ تلقائي أحدث بأجزاء من الثانية يجعل كل تجربة
        // تبدو قديمة.
        data: { lastTestSentAt: now, updatedAt: now },
      });
    }
    return { sent: results.length - failed.length, failed };
  }

  // ─────────────────────────────── المعاينة ───────────────────────────────

  /** رابط معاينة موقّع لإطار المحرّر — الإطار لا يحمل ترويسة المصادقة. */
  previewToken(id: string, adminId: string, now = Date.now()) {
    const payload = Buffer.from(
      JSON.stringify({ a: id, u: adminId, exp: now + PREVIEW_TTL_MS }),
    ).toString("base64url");
    return {
      token: `${payload}.${this.sign(payload)}`,
      expiresAt: new Date(now + PREVIEW_TTL_MS),
    };
  }

  verifyPreviewToken(
    token: string,
    now = Date.now(),
  ): { announcementId: string; adminId: string } {
    try {
      if (!token || token.length > 1024) throw new Error("length");
      const [payload, signature, extra] = token.split(".");
      if (!payload || !signature || extra !== undefined)
        throw new Error("shape");
      const expected = Buffer.from(this.sign(payload), "base64url");
      const actual = Buffer.from(signature, "base64url");
      if (
        actual.length !== expected.length ||
        !timingSafeEqual(actual, expected)
      ) {
        throw new Error("signature");
      }
      const parsed = JSON.parse(
        Buffer.from(payload, "base64url").toString("utf8"),
      ) as {
        a?: unknown;
        u?: unknown;
        exp?: unknown;
      };
      if (
        typeof parsed.a !== "string" ||
        typeof parsed.u !== "string" ||
        typeof parsed.exp !== "number" ||
        parsed.exp <= now
      ) {
        throw new Error("payload");
      }
      return { announcementId: parsed.a, adminId: parsed.u };
    } catch {
      throw new BadRequestException("رابط المعاينة غير صالح أو انتهت مدته");
    }
  }

  /** HTML البريد كما سيصل — للإطار داخل المحرّر. */
  async renderPreview(token: string): Promise<string> {
    const { announcementId, adminId } = this.verifyPreviewToken(token);
    const [announcement, admin] = await Promise.all([
      this.getOrThrow(announcementId),
      this.prisma.user.findUnique({
        where: { id: adminId },
        select: { fullName: true },
      }),
    ]);
    const card = await this.featuredCard(announcement.featuredCourseId);
    const message = announcementEmail({
      to: "preview@etra.sa",
      content: toEmailContent(announcement),
      recipientName: admin?.fullName,
      bootcamp: card,
      webOrigin: webOrigin(),
      unsubscribeUrl: `${webOrigin()}/student/email-preferences`,
    });
    // الروابط تُفتح في نافذة جديدة لا داخل الإطار.
    return message.html.replace("<head>", '<head>\n  <base target="_blank" />');
  }

  // ─────────────────────── مشتركة مع المُرسِل والمُجدوِل ───────────────────────

  /**
   * الجمهور: الحسابات النشطة في الدور المستهدف، ناقص من يملك وصولاً نشطاً إلى
   * المعسكر المروَّج (لا نبيع لأحد ما اشتراه).
   */
  async resolveRecipients(
    target: AnnouncementTarget,
    now = new Date(),
  ): Promise<Recipient[]> {
    return this.prisma.user.findMany({
      where: {
        deletedAt: null,
        status: "ACTIVE",
        ...(target.audience === ANNOUNCEMENT_AUDIENCE.ALL
          ? {}
          : { role: roleForAudience(target.audience) }),
        ...(target.featuredCourseId && target.excludeEnrolled
          ? {
              enrollments: {
                none: {
                  courseId: target.featuredCourseId,
                  ...activeEnrollmentWhere(now),
                },
              },
            }
          : {}),
      },
      select: { id: true, email: true, fullName: true, emailVerifiedAt: true },
    });
  }

  /**
   * من يُراسَل فعلاً: بريد مؤكَّد، ولم يوقف «إعلانات المنصة بالبريد». الإرسال
   * إلى عناوين غير مؤكَّدة يرتدّ ويضرّ سمعة نطاق etra.sa — فتتوقّف معه رسائل
   * كلمة المرور والفواتير أيضاً.
   */
  async mailable(recipients: Recipient[]): Promise<Recipient[]> {
    const optedOut = await this.lifecycle.newsOptedOut(
      recipients.map((user) => user.id),
    );
    return recipients.filter(
      (user) => user.emailVerifiedAt && !optedOut.has(user.id),
    );
  }

  /** بطاقة المعسكر المروَّج بحالته الآن — `null` إن لم يعد منشوراً. */
  async featuredCard(
    courseId: string | null,
  ): Promise<FeaturedBootcampCard | null> {
    if (!courseId) return null;
    const bootcamp = (await this.bootcamps.listPublished()).find(
      (row) => row.course.id === courseId,
    );
    if (!bootcamp) return null;
    const { course } = bootcamp;
    return {
      title: course.title,
      slug: course.slug,
      coverUrl: course.thumbnailUrl ?? null,
      shortDescription: course.shortDescription ?? null,
      startsAt: course.startsAt ?? null,
      mentorName: bootcamp.mentor?.fullName ?? null,
      isFree: course.isFree || Number(course.price) === 0,
      price: Number(course.price),
      compareAtPrice: course.compareAtPrice
        ? Number(course.compareAtPrice)
        : null,
      seatsLeft: bootcamp.seatsLeft,
      enrollmentOpen: bootcamp.enrollmentOpen,
    };
  }

  /** الإعلانات المجدولة التي حان موعدها. */
  dueScheduled(now = new Date()) {
    return this.prisma.announcement.findMany({
      where: { isPublished: false, scheduledAt: { lte: now } },
      select: { id: true, scheduledAt: true },
      orderBy: { scheduledAt: "asc" },
      take: 10,
    });
  }

  get mailConfigured(): boolean {
    return this.mail.isConfigured;
  }

  // ─────────────────────────────── داخلية ───────────────────────────────

  async externalAudiencePreview(rows: ExternalRecipient[]) {
    if (!rows.length) return { eligible: [], optedOut: 0, registered: 0 };
    const emails = rows.map((row) => row.email);
    const [stops, users] = await Promise.all([
      this.prisma.externalMarketingOptOut.findMany({
        where: { email: { in: emails } },
        select: { email: true },
      }),
      this.prisma.user.findMany({
        where: { email: { in: emails, mode: "insensitive" } },
        select: { email: true },
      }),
    ]);
    const blocked = new Set(stops.map((row) => row.email));
    const registered = new Set(users.map((row) => row.email.toLowerCase()));
    return {
      eligible: rows.filter(
        (row) => !blocked.has(row.email) && !registered.has(row.email),
      ),
      optedOut: rows.filter((row) => blocked.has(row.email)).length,
      registered: rows.filter(
        (row) => registered.has(row.email) && !blocked.has(row.email),
      ).length,
    };
  }

  externalUnsubscribeUrl(email: string) {
    const token = externalUnsubscribeToken(
      email,
      this.config.getOrThrow<string>("JWT_ACCESS_SECRET"),
    );
    return (
      webOrigin() +
      "/email/unsubscribe?source=external&token=" +
      encodeURIComponent(token)
    );
  }

  checkExternalUnsubscribe(token: string) {
    return verifyExternalUnsubscribeToken(
      token,
      this.config.getOrThrow<string>("JWT_ACCESS_SECRET"),
    );
  }

  async unsubscribeExternal(token: string) {
    const email = this.checkExternalUnsubscribe(token);
    await this.prisma.externalMarketingOptOut.upsert({
      where: { email },
      create: { email },
      update: {},
    });
    return { unsubscribed: true };
  }

  private assertExternalChannels(a: {
    externalAudience?: boolean;
    notifyInApp: boolean;
    sendEmail: boolean;
  }) {
    if (a.externalAudience && (a.notifyInApp || !a.sendEmail)) {
      throw new BadRequestException(
        "الجمهور الخارجي يستقبل البريد فقط؛ فعّل البريد وأوقف إشعار المنصة",
      );
    }
  }

  private async assertExternalReady(a: Announcement) {
    this.assertExternalChannels(a);
    if (a.externalAudience) {
      const result = await this.externalAudiencePreview(
        externalRecipients(a.externalRecipients),
      );
      if (!result.eligible.length)
        throw new BadRequestException(
          "أضف قائمة بها مستلم مؤهل واحد على الأقل",
        );
    }
  }

  private async pendingDeliveries(ids: string[]): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.announcementDelivery.groupBy({
      by: ["announcementId"],
      where: {
        announcementId: { in: ids },
        status: { in: ["PENDING", "SENDING"] },
      },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.announcementId, row._count._all]));
  }

  /**
   * الصور من نطاقات الصور المسموحة وحدها (نطاق التخزين): صورة من موقع آخر
   * تتغيّر أو تسقط بعد الإرسال، أو تعدّ من فتح بريدنا.
   * والمعسكر المروَّج معسكرٌ منشور فعلاً.
   */
  private async assertContent(input: {
    imageUrls?: string[];
    featuredCourseId?: string | null;
  }): Promise<void> {
    if (input.imageUrls?.length) {
      const allowed = new Set(resolveCspHosts(process.env).img);
      for (const url of input.imageUrls) {
        if (!allowed.has(new URL(url).origin)) {
          throw new BadRequestException(
            "ارفع الصور من المنصة — روابط المواقع الأخرى غير مقبولة",
          );
        }
      }
    }
    if (input.featuredCourseId) {
      const course = await this.prisma.course.findFirst({
        where: {
          id: input.featuredCourseId,
          kind: "BOOTCAMP",
          status: "PUBLISHED",
          deletedAt: null,
        },
        select: { id: true },
      });
      if (!course) throw new BadRequestException("المعسكر المختار غير منشور");
    }
  }

  private assertChannels(a: {
    notifyInApp: boolean;
    sendEmail: boolean;
  }): void {
    if (!a.notifyInApp && !a.sendEmail) {
      throw new BadRequestException(
        "اختر قناة واحدة على الأقل: داخل المنصة أو البريد",
      );
    }
  }

  private assertMailConfigured(): void {
    if (!this.mail.isConfigured) {
      throw new BadRequestException(
        "مزوّد البريد غير مضبوط على الخادم — أطفئ قناة البريد أو اضبط المزوّد",
      );
    }
  }

  /** مفتاح مشتقّ من سرّ JWT بوسم خاص — لا يصلح توقيعه لغرض آخر. */
  private sign(payload: string): string {
    const key = createHmac(
      "sha256",
      this.config.getOrThrow<string>("JWT_ACCESS_SECRET"),
    )
      .update("etra:announcement-preview:v1")
      .digest();
    return createHmac("sha256", key).update(payload).digest("base64url");
  }

  private async getOrThrow(id: string): Promise<Announcement> {
    const announcement = await this.prisma.announcement.findUnique({
      where: { id },
    });
    if (!announcement) throw new NotFoundException("الإعلان غير موجود");
    return announcement;
  }
}

/** قفل مشترك لإعادة المحاولة وحفظ نتيجة العامل: الحالة والعدّادات لا تتسابق. */
export async function lockAnnouncementDeliveries(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM announcements WHERE id = ${id}::uuid FOR UPDATE`;
}

/** يُستدعى بعد قفل الإعلان وقبل إنهاء معاملة تغيير حالة المستلمين. */
export async function refreshAnnouncementDeliveryCounters(tx: Prisma.TransactionClient, id: string) {
  const counts = await tx.announcementDelivery.groupBy({
    by: ["status"], where: { announcementId: id }, _count: { _all: true },
  });
  const count = (status: AnnouncementDeliveryStatus) =>
    counts.find((row) => row.status === status)?._count._all ?? 0;
  await tx.announcement.updateMany({
    where: { id },
    data: { emailedCount: count("SENT"), emailFailedCount: count("FAILED") },
  });
}

export function toEmailContent(a: Announcement): AnnouncementEmailContent {
  return {
    id: a.id,
    title: a.title,
    body: a.body,
    emailSubject: a.emailSubject,
    preheader: a.preheader,
    imageUrls: a.imageUrls,
    ctaLabel: a.ctaLabel,
    ctaUrl: a.ctaUrl,
    personalize: a.personalize,
  };
}

/** الجماهير التي تشمل هذا الدور — ALL يصل الجميع دائماً. */
function audiencesForRole(role: string) {
  const specific =
    role === ROLES.MENTOR
      ? ANNOUNCEMENT_AUDIENCE.MENTORS
      : role === ROLES.AMBASSADOR
        ? ANNOUNCEMENT_AUDIENCE.AMBASSADORS
        : ANNOUNCEMENT_AUDIENCE.STUDENTS;
  return [ANNOUNCEMENT_AUDIENCE.ALL, specific];
}

function roleForAudience(audience: string): Role {
  if (audience === ANNOUNCEMENT_AUDIENCE.MENTORS) return "MENTOR";
  if (audience === ANNOUNCEMENT_AUDIENCE.AMBASSADORS) return "AMBASSADOR";
  return "STUDENT";
}
