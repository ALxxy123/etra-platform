import { beforeEach, describe, expect, it, vi } from "vitest";
import { BadRequestException } from "@nestjs/common";
import { AnnouncementDispatcher } from "./announcement.dispatcher";
import { AnnouncementScheduleChangedError } from "./announcements.service";

/* eslint-disable @typescript-eslint/no-explicit-any */
const NOW = new Date("2026-09-29T10:00:00Z");
const ANN = {
  id: "ann",
  title: "عنوان",
  body: "نص",
  imageUrls: [],
  personalize: true,
  featuredCourseId: null,
};

function claimed(userId: string, attempts = 1) {
  return { id: `d-${userId}`, announcementId: "ann", userId, attempts, nextAttemptAt: NOW };
}

describe("AnnouncementDispatcher", () => {
  let prisma: any;
  let mail: any;
  let lifecycle: any;
  let announcements: any;
  let dispatcher: AnnouncementDispatcher;

  const outcomeFor = (id: string) =>
    prisma.announcementDelivery.updateMany.mock.calls
      .map((call: any[]) => call[0])
      .find((arg: any) => arg.where.id === id)?.data;

  beforeEach(() => {
    prisma = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      announcement: {
        findUnique: vi.fn().mockResolvedValue(ANN),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      announcementDelivery: {
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        groupBy: vi.fn().mockResolvedValue([
          { status: "SENT", _count: { _all: 1 } },
          { status: "SKIPPED", _count: { _all: 2 } },
        ]),
      },
      user: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "ok",
            email: "ok@x.sa",
            fullName: "سارة",
            status: "ACTIVE",
            deletedAt: null,
            emailVerifiedAt: NOW,
          },
          {
            id: "off",
            email: "off@x.sa",
            fullName: "خالد",
            status: "ACTIVE",
            deletedAt: null,
            emailVerifiedAt: NOW,
          },
          {
            id: "gone",
            email: "g@x.sa",
            fullName: "نورة",
            status: "SUSPENDED",
            deletedAt: null,
            emailVerifiedAt: NOW,
          },
        ]),
      },
    };
    prisma.$transaction = vi.fn(async (work: (tx: any) => unknown) =>
      work(prisma),
    );
    mail = { isConfigured: true, send: vi.fn().mockResolvedValue(true) };
    lifecycle = {
      newsOptedOut: vi.fn().mockResolvedValue(new Set(["off"])),
      unsubscribeUrl: vi
        .fn()
        .mockReturnValue("https://etra.sa/email/unsubscribe?token=t"),
    };
    announcements = {
      externalAudiencePreview: vi
        .fn()
        .mockResolvedValue({
          eligible: [{ email: "new@example.com", fullName: "سارة" }],
        }),
      externalUnsubscribeUrl: vi
        .fn()
        .mockReturnValue(
          "https://etra.sa/email/unsubscribe?source=external&token=t",
        ),
      featuredCard: vi.fn().mockResolvedValue(null),
      dueScheduled: vi.fn().mockResolvedValue([]),
      publish: vi.fn(),
    };
    dispatcher = new AnnouncementDispatcher(
      prisma,
      mail,
      lifecycle,
      announcements,
    );
  });

  it("sends personalized external email and skips opt-outs discovered at dispatch", async () => {
    prisma.$queryRaw.mockResolvedValue([
      {
        id: "external-ok",
        announcementId: "ann",
        userId: null,
        recipientEmail: "new@example.com",
        recipientName: "سارة",
        attempts: 1,
        nextAttemptAt: NOW,
      },
      {
        id: "external-stop",
        announcementId: "ann",
        userId: null,
        recipientEmail: "stopped@example.com",
        recipientName: "خالد",
        attempts: 1,
        nextAttemptAt: NOW,
      },
    ]);
    await expect(dispatcher.process()).resolves.toBe(2);
    expect(mail.send).toHaveBeenCalledTimes(1);
    expect(mail.send.mock.calls[0][0]).toMatchObject({ to: "new@example.com" });
    expect(mail.send.mock.calls[0][0].text).toContain("سارة");
    expect(mail.send.mock.calls[0][0].text).toContain("source=external");
    expect(outcomeFor("external-ok").status).toBe("SENT");
    expect(outcomeFor("external-stop").status).toBe("SKIPPED");
    expect(lifecycle.newsOptedOut).toHaveBeenCalledWith([]);
  });

  it("يعيد فحص الأهلية وقت الإرسال ويرسل لمن بقي مؤهّلاً فقط", async () => {
    prisma.$queryRaw.mockResolvedValue([
      claimed("ok"),
      claimed("off"),
      claimed("gone"),
    ]);

    await expect(dispatcher.process()).resolves.toBe(3);

    expect(mail.send).toHaveBeenCalledTimes(1);
    expect(mail.send.mock.calls[0][0].to).toBe("ok@x.sa");
    expect(mail.send.mock.calls[0][0].text).toContain("إيقاف بريد الإعلانات");
    expect(outcomeFor("d-ok").status).toBe("SENT");
    expect(outcomeFor("d-off").status).toBe("SKIPPED");
    expect(outcomeFor("d-gone").status).toBe("SKIPPED");
    // العدّادات من الصندوق نفسه
    expect(prisma.announcement.updateMany).toHaveBeenCalledWith({
      where: { id: "ann" },
      data: { emailedCount: 1, emailFailedCount: 0 },
    });
  });

  it("رفض المزوّد يعيد الجدولة، واستنفاد المحاولات يُفشل", async () => {
    mail.send.mockResolvedValue(false);
    prisma.$queryRaw.mockResolvedValue([claimed("ok", 1)]);
    await dispatcher.process();
    expect(outcomeFor("d-ok")).toMatchObject({ status: "PENDING" });
    expect(outcomeFor("d-ok").nextAttemptAt).toBeInstanceOf(Date);

    prisma.announcementDelivery.updateMany.mockClear();
    prisma.$queryRaw.mockResolvedValue([claimed("ok", 3)]);
    await dispatcher.process();
    expect(outcomeFor("d-ok").status).toBe("FAILED");
  });

  it("خطأ ملتبس لا يُعاد — ربما وصلت الرسالة", async () => {
    mail.send.mockRejectedValue(new Error("timeout"));
    prisma.$queryRaw.mockResolvedValue([claimed("ok", 1)]);
    await dispatcher.process();
    expect(outcomeFor("d-ok").status).toBe("FAILED");
    expect(outcomeFor("d-ok").lastError).toContain("ربما وصلت");
  });

  it("لا يعمل بلا مزوّد بريد", async () => {
    mail.isConfigured = false;
    await expect(dispatcher.process()).resolves.toBe(0);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it("saves outcomes and refreshed counters after the shared campaign lock", async () => {
    prisma.$queryRaw.mockResolvedValue([claimed("ok")]);
    await dispatcher.process();
    expect(prisma.$queryRaw.mock.calls.some((call: any[]) =>
      call[0].join("").includes("date_trunc('milliseconds', NOW())"),
    )).toBe(true);
    const lockIndex = prisma.$queryRaw.mock.calls.findIndex((call: any[]) =>
      call[0].join("").includes("FROM announcements"),
    );
    expect(lockIndex).toBeGreaterThan(-1);
    expect(prisma.$queryRaw.mock.invocationCallOrder[lockIndex]).toBeLessThan(
      prisma.announcementDelivery.updateMany.mock.invocationCallOrder[0],
    );
    expect(prisma.announcementDelivery.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "d-ok", status: "SENDING", attempts: 1, nextAttemptAt: NOW },
    }));
    expect(prisma.announcementDelivery.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.announcementDelivery.groupBy.mock.invocationCallOrder[0],
    );
  });

  it("a late outcome cannot overwrite a newly claimed manual retry", async () => {
    prisma.$queryRaw.mockResolvedValue([claimed("ok")]);
    const newerLease = new Date(NOW.getTime() + 10_000);
    const current = { status: "SENDING", attempts: 1, nextAttemptAt: newerLease };
    prisma.announcementDelivery.updateMany.mockImplementation(async ({ where, data }: any) => {
      if (where.status === current.status && where.attempts === current.attempts &&
          where.nextAttemptAt?.getTime() === current.nextAttemptAt.getTime()) {
        Object.assign(current, data);
        return { count: 1 };
      }
      return { count: 0 };
    });
    await expect(dispatcher.process()).resolves.toBe(1);
    expect(current).toEqual({ status: "SENDING", attempts: 1, nextAttemptAt: newerLease });
  });

  it("يحدّث عدّاد الرسائل المستعادة حتى مع صندوق انتظار فارغ", async () => {
    prisma.announcementDelivery.findMany.mockResolvedValue([
      { announcementId: "ann" },
    ]);
    prisma.announcementDelivery.groupBy.mockResolvedValue([
      { status: "FAILED", _count: { _all: 2 } },
      { status: "SENT", _count: { _all: 4 } },
    ]);
    await expect(dispatcher.process()).resolves.toBe(0);
    expect(prisma.announcement.updateMany).toHaveBeenCalledWith({
      where: { id: "ann" },
      data: { emailedCount: 4, emailFailedCount: 2 },
    });
    expect(mail.send).not.toHaveBeenCalled();
  });

  it("لا يمحو موعداً بديلاً عند فشل محاولة نشر قديمة", async () => {
    announcements.dueScheduled.mockResolvedValue([
      { id: "bad", scheduledAt: NOW },
    ]);
    announcements.publish.mockRejectedValue(
      new Error("database temporarily unavailable"),
    );
    await expect(dispatcher.publishDue(NOW)).resolves.toBe(0);
    expect(prisma.announcement.updateMany).not.toHaveBeenCalled();
  });

  it("يتجاهل الموعد الذي تغيّر دون احتسابه نشراً أو إلغاء موعده الجديد", async () => {
    announcements.dueScheduled.mockResolvedValue([
      { id: "changed", scheduledAt: NOW },
    ]);
    announcements.publish.mockRejectedValue(
      new AnnouncementScheduleChangedError(),
    );
    await expect(dispatcher.publishDue(NOW)).resolves.toBe(0);
    expect(announcements.publish).toHaveBeenCalledWith("changed", {}, NOW);
    expect(prisma.announcement.updateMany).not.toHaveBeenCalled();
  });

  it("المُجدوِل ينشر ما حان، ويعيد الفاشل مسودّةً بدل التكرار كل دقيقة", async () => {
    announcements.dueScheduled.mockResolvedValue([
      { id: "good", scheduledAt: NOW },
      { id: "bad", scheduledAt: NOW },
    ]);
    announcements.publish.mockImplementation(async (id: string) => {
      if (id === "bad") throw new BadRequestException("مزوّد البريد غير مضبوط");
    });

    await expect(dispatcher.publishDue(NOW)).resolves.toBe(1);
    expect(prisma.announcement.updateMany).toHaveBeenCalledWith({
      where: { id: "bad", isPublished: false, scheduledAt: NOW },
      data: { scheduledAt: null },
    });
  });
});
