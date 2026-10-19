import { BadRequestException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AnnouncementsService,
  announcementState,
} from "./announcements.service";
import {
  announcementDeliveriesQuerySchema,
  retryAnnouncementDeliveriesSchema,
} from "./dto/announcement.dto";

/* eslint-disable @typescript-eslint/no-explicit-any */
const NOW = new Date("2026-09-29T10:00:00Z");

function announcement(overrides: Record<string, unknown> = {}): any {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    title: "معسكر جديد",
    body: "التسجيل مفتوح",
    audience: "ALL",
    isPublished: false,
    publishedAt: null,
    expiresAt: null,
    notifiedCount: 0,
    emailedCount: 0,
    emailQueuedCount: 0,
    emailFailedCount: 0,
    notifyInApp: true,
    sendEmail: true,
    imageUrls: [],
    ctaLabel: null,
    ctaUrl: null,
    emailSubject: null,
    preheader: null,
    personalize: true,
    featuredCourseId: null,
    excludeEnrolled: true,
    scheduledAt: null,
    lastTestSentAt: null,
    createdById: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

const users = [
  { id: "u1", email: "a@x.sa", fullName: "سارة", emailVerifiedAt: NOW },
  { id: "u2", email: "b@x.sa", fullName: "خالد", emailVerifiedAt: null },
  { id: "u3", email: "c@x.sa", fullName: "نورة", emailVerifiedAt: NOW },
];

describe("AnnouncementsService", () => {
  let prisma: any;
  let mail: any;
  let lifecycle: any;
  let bootcamps: any;
  let service: AnnouncementsService;
  const previousOrigin = process.env.WEB_ORIGIN;

  beforeEach(() => {
    process.env.WEB_ORIGIN = "https://etra.sa";
    prisma = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      announcement: {
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn().mockResolvedValue(announcement()),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        update: vi.fn(async ({ data }: any) => announcement({ ...data })),
        create: vi.fn(async ({ data }: any) => announcement(data)),
      },
      user: {
        findMany: vi.fn().mockResolvedValue(users),
        findUnique: vi.fn().mockResolvedValue({ fullName: "الأدمن" }),
      },
      externalMarketingOptOut: {
        findMany: vi.fn().mockResolvedValue([]),
        upsert: vi.fn().mockResolvedValue({}),
      },
      course: { findFirst: vi.fn().mockResolvedValue({ id: "c1" }) },
      notification: { createMany: vi.fn().mockResolvedValue({ count: 3 }) },
      announcementDelivery: {
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        groupBy: vi.fn().mockResolvedValue([]),
      },
      $transaction: vi.fn(async (work: (tx: any) => unknown) => work(prisma)),
    };
    mail = { isConfigured: true, send: vi.fn().mockResolvedValue(true) };
    lifecycle = { newsOptedOut: vi.fn().mockResolvedValue(new Set(["u3"])) };
    bootcamps = { listPublished: vi.fn().mockResolvedValue([]) };
    const config = { getOrThrow: vi.fn().mockReturnValue("jwt-secret") };
    service = new AnnouncementsService(
      prisma,
      mail,
      config as any,
      lifecycle,
      bootcamps,
    );
  });

  afterEach(() => {
    process.env.WEB_ORIGIN = previousOrigin;
  });

  describe("delivery report and manual retry", () => {
    const id = announcement().id;
    const deliveryId = "22222222-2222-4222-8222-222222222222";
    const acknowledged = { acknowledgePossibleDuplicates: true as const };

    it("validates filters, bounded paging and explicit retry acknowledgement", () => {
      expect(announcementDeliveriesQuerySchema.parse({})).toEqual({
        status: "FAILED", search: "", page: 1,
      });
      expect(announcementDeliveriesQuerySchema.parse({ page: "2", search: " Sara " }))
        .toMatchObject({ page: 2, search: "Sara" });
      for (const query of [
        { status: "UNKNOWN" }, { page: "0" }, { page: "1.5" },
        { page: "1000001" }, { page: "no" }, { search: "x".repeat(201) },
        { status: ["SENT", "FAILED"] }, { pageSize: "50000" },
      ]) expect(announcementDeliveriesQuerySchema.safeParse(query).success).toBe(false);
      for (const body of [
        {}, { acknowledgePossibleDuplicates: false },
        { ...acknowledged, deliveryIds: [] },
        { ...acknowledged, deliveryIds: ["bad"] },
        { ...acknowledged, deliveryIds: [deliveryId, deliveryId] },
        { ...acknowledged, deliveryIds: Array(501).fill(deliveryId) },
        { ...acknowledged, announcementId: "another" },
      ]) expect(retryAnnouncementDeliveriesSchema.safeParse(body).success).toBe(false);
      expect(retryAnnouncementDeliveriesSchema.parse(acknowledged)).toEqual(acknowledged);
    });

    it("lists external snapshots and internal contact names with scoped search and global counts", async () => {
      const base = { status: "FAILED", attempts: 3, lastError: "رفض المزوّد", sentAt: null, updatedAt: NOW };
      prisma.announcementDelivery.findMany.mockResolvedValue([
        { ...base, id: "external", recipientEmail: "external@example.com", recipientName: "سارة", user: null },
        { ...base, id: "internal", recipientEmail: null, recipientName: null, user: { email: "user@example.com", fullName: "نورة" } },
      ]);
      prisma.announcementDelivery.count.mockResolvedValue(2);
      prisma.announcementDelivery.groupBy.mockResolvedValue([
        { status: "FAILED", _count: { _all: 7 } },
        { status: "SENT", _count: { _all: 9 } },
      ]);
      const report = await service.deliveriesForAdmin(id, { status: "FAILED", search: "example", page: 2 });
      expect(report).toMatchObject({
        total: 2, page: 2, pageSize: 50,
        counts: { FAILED: 7, SENT: 9, PENDING: 0, SENDING: 0, SKIPPED: 0 },
        items: [
          { id: "external", email: "external@example.com", name: "سارة" },
          { id: "internal", email: "user@example.com", name: "نورة" },
        ],
      });
      const listing = prisma.announcementDelivery.findMany.mock.calls[0][0];
      expect(listing).toMatchObject({ where: { announcementId: id, status: "FAILED" }, skip: 50, take: 50 });
      expect(listing.where.OR).toHaveLength(4);
      expect(prisma.announcementDelivery.count).toHaveBeenCalledWith({ where: listing.where });
      expect(prisma.announcementDelivery.groupBy).toHaveBeenCalledWith({
        by: ["status"], where: { announcementId: id }, _count: { _all: true },
      });
      expect(prisma.$transaction.mock.calls[0][1]).toEqual({ isolationLevel: "RepeatableRead" });
    });

    it("ALL lists every delivery state and missing announcements return not found", async () => {
      await service.deliveriesForAdmin(id, { status: "ALL", search: "", page: 1 });
      expect(prisma.announcementDelivery.findMany.mock.calls[0][0].where).toEqual({ announcementId: id });
      prisma.announcement.findUnique.mockResolvedValue(null);
      await expect(service.deliveriesForAdmin(id, { status: "ALL", search: "", page: 1 }))
        .rejects.toThrow("الإعلان غير موجود");
    });

    it("requeues selected failed rows atomically without changing original queue total", async () => {
      prisma.announcement.findUnique.mockResolvedValue(announcement({ isPublished: true }));
      prisma.announcementDelivery.groupBy.mockResolvedValue([
        { status: "FAILED", _count: { _all: 2 } }, { status: "SENT", _count: { _all: 5 } },
      ]);
      await expect(service.retryDeliveries(id, { ...acknowledged, deliveryIds: [deliveryId] })).resolves.toEqual({ queued: 1 });
      expect(prisma.announcementDelivery.updateMany).toHaveBeenCalledWith({
        where: { announcementId: id, status: "FAILED", id: { in: [deliveryId] } },
        data: { status: "PENDING", attempts: 0, nextAttemptAt: expect.any(Date) },
      });
      expect(prisma.announcement.updateMany).toHaveBeenCalledWith({
        where: { id }, data: { emailedCount: 5, emailFailedCount: 2 },
      });
      expect(prisma.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        prisma.announcementDelivery.updateMany.mock.invocationCallOrder[0],
      );
      expect(mail.send).not.toHaveBeenCalled();
      expect(prisma.announcementDelivery.createMany).not.toHaveBeenCalled();
    });

    it("concurrent and repeated retries touch only same-campaign FAILED rows", async () => {
      prisma.announcement.findUnique.mockResolvedValue(announcement({ isPublished: true }));
      const rows = [
        ...["FAILED", "PENDING", "SENDING", "SENT", "SKIPPED"].map((status, index) => ({ id: String(index), announcementId: id, status })),
        { id: "foreign", announcementId: "another", status: "FAILED" },
      ];
      prisma.announcementDelivery.updateMany.mockImplementation(async ({ where, data }: any) => {
        const matching = rows.filter((row) => row.announcementId === where.announcementId && row.status === where.status);
        for (const row of matching) row.status = data.status;
        return { count: matching.length };
      });
      const results = await Promise.all([
        service.retryDeliveries(id, acknowledged), service.retryDeliveries(id, acknowledged),
      ]);
      expect(results.map((result) => result.queued).sort()).toEqual([0, 1]);
      await expect(service.retryDeliveries(id, acknowledged)).resolves.toEqual({ queued: 0 });
      expect(rows.map((row) => row.status)).toEqual(["PENDING", "PENDING", "SENDING", "SENT", "SKIPPED", "FAILED"]);
      expect(prisma.announcementDelivery.updateMany.mock.calls[0][0].where).toEqual({ announcementId: id, status: "FAILED" });
    });

    it("requires a published email announcement and configured provider", async () => {
      for (const overrides of [{ isPublished: false }, { isPublished: true, sendEmail: false }]) {
        prisma.announcement.findUnique.mockResolvedValue(announcement(overrides));
        await expect(service.retryDeliveries(id, acknowledged)).rejects.toBeInstanceOf(BadRequestException);
      }
      prisma.announcement.findUnique.mockResolvedValue(null);
      await expect(service.retryDeliveries(id, acknowledged)).rejects.toThrow("الإعلان غير موجود");
      mail.isConfigured = false;
      await expect(service.retryDeliveries(id, acknowledged)).rejects.toThrow("مزوّد البريد غير مضبوط");
      expect(prisma.announcementDelivery.updateMany).not.toHaveBeenCalled();
    });
  });

  describe("external Excel audience", () => {
    const rows = [
      { email: "sara@example.com", fullName: "سارة" },
      { email: "stopped@example.com", fullName: "خالد" },
      { email: "registered@example.com", fullName: "نورة" },
    ];

    it("returns lightweight list summaries and keeps imported contacts on the detail endpoint", async () => {
      prisma.announcement.findMany.mockResolvedValue([
        announcement({ externalAudience: true, externalRecipients: rows }),
      ]);
      prisma.announcement.findUnique.mockResolvedValue(
        announcement({ externalAudience: true, externalRecipients: rows }),
      );
      const listed = await service.listForAdmin();
      expect(listed[0]?.externalRecipients).toBeUndefined();
      expect(listed[0]?.externalRecipientCount).toBe(3);
      expect(
        (await service.getForAdmin(announcement().id)).externalRecipients,
      ).toEqual(rows);
    });

    it("previews eligible recipients and excludes opt-outs and registered emails", async () => {
      prisma.externalMarketingOptOut.findMany.mockResolvedValue([
        { email: rows[1]!.email },
      ]);
      prisma.user.findMany.mockResolvedValue([
        { email: "REGISTERED@example.com" },
      ]);
      const result = await service.audiencePreview({
        externalAudience: true,
        externalRecipients: rows,
        audience: "ALL",
        excludeEnrolled: true,
      });
      expect(result).toMatchObject({
        recipients: 3,
        emailable: 1,
        optedOut: 1,
        registered: 1,
        unverified: 0,
      });
    });

    it("queues external snapshots without creating users or platform notifications", async () => {
      prisma.announcement.findUnique.mockResolvedValue(
        announcement({
          externalAudience: true,
          externalRecipients: rows,
          notifyInApp: false,
        }),
      );
      prisma.externalMarketingOptOut.findMany.mockResolvedValue([
        { email: rows[1]!.email },
      ]);
      prisma.user.findMany.mockResolvedValue([{ email: rows[2]!.email }]);
      await service.publish(announcement().id, {});
      expect(prisma.notification.createMany).not.toHaveBeenCalled();
      expect(prisma.announcementDelivery.createMany).toHaveBeenCalledWith({
        data: [
          {
            announcementId: announcement().id,
            recipientEmail: rows[0]!.email,
            recipientName: "سارة",
          },
        ],
        skipDuplicates: true,
      });
      expect(prisma.announcement.update).toHaveBeenCalledWith({
        where: { id: announcement().id },
        data: { notifiedCount: 0, emailQueuedCount: 1 },
      });
      expect(mail.send).not.toHaveBeenCalled();
    });

    it("rejects an empty external campaign and incompatible channels", async () => {
      prisma.announcement.findUnique.mockResolvedValue(
        announcement({
          externalAudience: true,
          externalRecipients: [],
          notifyInApp: false,
        }),
      );
      await expect(service.publish(announcement().id, {})).rejects.toThrow(
        /مستلم/,
      );
      prisma.announcement.findUnique.mockResolvedValue(
        announcement({
          externalAudience: true,
          externalRecipients: rows,
          notifyInApp: true,
        }),
      );
      await expect(service.publish(announcement().id, {})).rejects.toThrow(
        /البريد فقط/,
      );
      expect(prisma.announcementDelivery.createMany).not.toHaveBeenCalled();
    });

    it("persists unsubscribe idempotently without requiring an account", async () => {
      const url = new URL(service.externalUnsubscribeUrl(rows[0]!.email));
      const token = url.searchParams.get("token")!;
      expect(url.searchParams.get("source")).toBe("external");
      expect(service.checkExternalUnsubscribe(token)).toBe(rows[0]!.email);
      await service.unsubscribeExternal(token);
      await service.unsubscribeExternal(token);
      expect(prisma.externalMarketingOptOut.upsert).toHaveBeenCalledWith({
        where: { email: rows[0]!.email },
        create: { email: rows[0]!.email },
        update: {},
      });
    });

    it("rejects editing after publication wins the race", async () => {
      prisma.announcement.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        service.update(announcement().id, { body: "محتوى جديد" }),
      ).rejects.toThrow(/تغيّرت/);
      expect(prisma.announcement.update).not.toHaveBeenCalled();
    });
  });

  describe("publish", () => {
    it("ينشر الموعد الذي ما زال سارياً", async () => {
      prisma.announcement.findUnique.mockResolvedValue(
        announcement({ scheduledAt: NOW }),
      );
      await service.publish(announcement().id, {}, NOW);
      expect(prisma.announcementDelivery.createMany).toHaveBeenCalled();
    });

    it("يتجاهل موعداً أُلغي قبل بدء تجهيز الجمهور", async () => {
      await expect(
        service.publish(announcement().id, {}, NOW),
      ).rejects.toThrow();
      expect(prisma.user.findMany).not.toHaveBeenCalled();
      expect(prisma.announcementDelivery.createMany).not.toHaveBeenCalled();
    });

    it.each([null, new Date(NOW.getTime() + 3600_000)])(
      "لا ينشر موعداً أُلغي أو تغيّر أثناء تجهيز الجمهور: %s",
      async (scheduledAt) => {
        prisma.announcement.findUnique.mockResolvedValue(
          announcement({ scheduledAt: NOW }),
        );
        let storedSchedule: Date | null = NOW;
        prisma.user.findMany.mockImplementation(async () => {
          storedSchedule = scheduledAt;
          return users;
        });
        prisma.announcement.updateMany.mockImplementation(
          async ({ where }: any) => ({
            count:
              !where.scheduledAt ||
              storedSchedule?.getTime() === where.scheduledAt.getTime()
                ? 1
                : 0,
          }),
        );
        await expect(
          service.publish(announcement().id, {}, NOW),
        ).rejects.toThrow();
        expect(prisma.notification.createMany).not.toHaveBeenCalled();
        expect(prisma.announcementDelivery.createMany).not.toHaveBeenCalled();
      },
    );

    it("يرفض إلغاء الجدولة إن سبق النشر الكتابة ولا يعرض نجاحاً كاذباً", async () => {
      prisma.announcement.findUnique.mockResolvedValue(
        announcement({ scheduledAt: NOW }),
      );
      prisma.announcement.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.unschedule("id")).rejects.toThrow(/منشور/);
    });

    it("ينشئ الإشعارات للجميع ويضع البريد في الصندوق لمن بريده مؤكَّد ولم يوقفه — بلا إرسال داخل الطلب", async () => {
      await service.publish(announcement().id, {});

      expect(prisma.notification.createMany.mock.calls[0][0].data).toHaveLength(
        3,
      );
      const queued = prisma.announcementDelivery.createMany.mock.calls[0][0];
      expect(queued.data.map((row: any) => row.userId)).toEqual(["u1"]);
      expect(queued.skipDuplicates).toBe(true);
      expect(mail.send).not.toHaveBeenCalled();
      expect(prisma.announcement.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { notifiedCount: 3, emailQueuedCount: 1 },
        }),
      );
    });

    it("المطالبة الذرّية: نشرٌ سبقه غيره يُرفض ولا يكرّر الإشعارات", async () => {
      prisma.announcement.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        service.publish(announcement().id, {}),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.notification.createMany).not.toHaveBeenCalled();
      expect(prisma.announcementDelivery.createMany).not.toHaveBeenCalled();
    });

    it("يرفض بريداً بلا مزوّد مضبوط بدل أن يعلق في الصندوق", async () => {
      mail.isConfigured = false;
      await expect(service.publish(announcement().id, {})).rejects.toThrow(
        /مزوّد البريد/,
      );
      expect(prisma.announcement.updateMany).not.toHaveBeenCalled();
    });

    it("يرفض إعلاناً بلا أي قناة", async () => {
      prisma.announcement.findUnique.mockResolvedValue(
        announcement({ notifyInApp: false, sendEmail: false }),
      );
      await expect(service.publish(announcement().id, {})).rejects.toThrow(
        /قناة/,
      );
    });

    it("حملة بريد فقط لا تُنشئ إشعارات داخل المنصة", async () => {
      prisma.announcement.findUnique.mockResolvedValue(
        announcement({ notifyInApp: false }),
      );
      await service.publish(announcement().id, {});
      expect(prisma.notification.createMany).not.toHaveBeenCalled();
      expect(prisma.announcementDelivery.createMany).toHaveBeenCalled();
    });
  });

  it("يستبعد المشتركين في المعسكر المروَّج من الجمهور", async () => {
    await service.resolveRecipients({
      audience: "STUDENTS",
      featuredCourseId: "c1",
      excludeEnrolled: true,
    });
    const where = prisma.user.findMany.mock.calls[0][0].where;
    expect(where.role).toBe("STUDENT");
    expect(where.enrollments.none.courseId).toBe("c1");
  });

  it("معاينة الجمهور تفصّل من سيصله البريد فعلاً", async () => {
    await expect(
      service.audiencePreview({
        audience: "ALL",
        excludeEnrolled: true,
        externalAudience: false,
        externalRecipients: [],
      }),
    ).resolves.toEqual({
      recipients: 3,
      emailable: 1,
      optedOut: 1,
      unverified: 1,
      mailConfigured: true,
    });
  });

  describe("update", () => {
    it("لا يُعدَّل إعلان منشور", async () => {
      prisma.announcement.findUnique.mockResolvedValue(
        announcement({ isPublished: true }),
      );
      await expect(service.update("id", { title: "جديد" })).rejects.toThrow(
        /منشور/,
      );
    });

    it("يرفض صورة من نطاق غير نطاق التخزين", async () => {
      await expect(
        service.update("id", { imageUrls: ["https://evil.example/x.jpg"] }),
      ).rejects.toThrow(/ارفع الصور من المنصة/);
    });

    it("يرفض زرّاً بنصّ بلا رابط بعد الدمج مع المحفوظ", async () => {
      await expect(service.update("id", { ctaLabel: "سجّل" })).rejects.toThrow(
        /زرّ الدعوة/,
      );
    });
  });

  describe("schedule", () => {
    it("لا يؤكد إعادة الجدولة إذا نُشر الإعلان أثناء الطلب", async () => {
      prisma.announcement.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        service.schedule("id", new Date(Date.now() + 3600_000)),
      ).rejects.toThrow(/منشور/);
    });
    it("يرفض موعداً قريباً جداً أو بعيداً جداً", async () => {
      await expect(
        service.schedule("id", new Date(Date.now() + 30_000)),
      ).rejects.toThrow(/دقيقتين/);
      await expect(
        service.schedule("id", new Date(Date.now() + 100 * 24 * 3600_000)),
      ).rejects.toThrow(/٩٠ يوماً/);
    });

    it("يجدول موعداً صالحاً", async () => {
      const at = new Date(Date.now() + 3600_000);
      await service.schedule("id", at);
      expect(prisma.announcement.updateMany).toHaveBeenCalledWith({
        where: { id: "id", isPublished: false },
        data: { scheduledAt: at },
      });
    });
  });

  describe("sendTest", () => {
    it("يرسل إلى بريد الأدمن بعلامة [تجربة] ويختم وقت التجربة", async () => {
      const result = await service.sendTest("id", {
        id: "admin",
        email: "admin@etra.sa",
        fullName: "أحمد",
      });
      expect(result).toEqual({ sent: 1, failed: [] });
      const sent = mail.send.mock.calls[0][0];
      expect(sent.to).toBe("admin@etra.sa");
      expect(sent.subject.startsWith("[تجربة]")).toBe(true);
      const stamp = prisma.announcement.update.mock.calls[0][0].data;
      expect(stamp.lastTestSentAt).toEqual(stamp.updatedAt);
    });

    it("لا يختم التجربة إن رُفضت رسالة", async () => {
      mail.send.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
      const result = await service.sendTest(
        "id",
        { id: "a", email: "a@x.sa" },
        ["one@x.sa", "two@x.sa"],
      );
      expect(result).toEqual({ sent: 1, failed: ["two@x.sa"] });
      expect(prisma.announcement.update).not.toHaveBeenCalled();
    });
  });

  describe("preview token", () => {
    it("يتحقّق من التوقيع والمدة", () => {
      const { token } = service.previewToken("ann", "admin", NOW.getTime());
      expect(service.verifyPreviewToken(token, NOW.getTime() + 1000)).toEqual({
        announcementId: "ann",
        adminId: "admin",
      });
      expect(() =>
        service.verifyPreviewToken(token, NOW.getTime() + 31 * 60_000),
      ).toThrow();
      const [payload] = token.split(".");
      expect(() => service.verifyPreviewToken(`${payload}.forged`)).toThrow();
    });

    it("المعاينة تفتح الروابط خارج الإطار", async () => {
      const { token } = service.previewToken("ann", "admin");
      const html = await service.renderPreview(token);
      expect(html).toContain('<base target="_blank" />');
      expect(html).toContain("مرحباً الأدمن،");
    });
  });
});

describe("announcementState", () => {
  const base = {
    isPublished: false,
    scheduledAt: null,
    expiresAt: null,
    emailQueuedCount: 0,
    emailedCount: 0,
    emailFailedCount: 0,
  };
  it("يشتقّ الحالة", () => {
    expect(announcementState(base)).toBe("DRAFT");
    expect(announcementState({ ...base, scheduledAt: NOW })).toBe("SCHEDULED");
    expect(
      announcementState({ ...base, isPublished: true, pendingDeliveries: 4 }),
    ).toBe("SENDING");
    expect(announcementState({ ...base, isPublished: true }, NOW)).toBe("SENT");
    expect(
      announcementState(
        { ...base, isPublished: true, expiresAt: new Date(NOW.getTime() - 1) },
        NOW,
      ),
    ).toBe("EXPIRED");
  });
});
