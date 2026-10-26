import { describe, expect, it, vi } from "vitest";
import { ReportsService } from "./reports.service";

function build(options?: {
  rows?: unknown[];
  firstPaidAt?: Date | null;
  users?: Array<{ id: string; fullName: string; email: string }>;
}) {
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue(options?.rows ?? []),
    payment: {
      aggregate: vi.fn().mockResolvedValue({
        _min: {
          paidAt:
            options?.firstPaidAt === undefined
              ? new Date("2026-08-31T22:30:00.000Z")
              : options.firstPaidAt,
        },
      }),
    },
    user: {
      findMany: vi.fn().mockResolvedValue(options?.users ?? []),
      findFirst: vi.fn().mockResolvedValue(options?.users?.[0] ?? null),
    },
  };
  const settings = { get: vi.fn().mockResolvedValue(40) };
  return {
    prisma,
    service: new ReportsService(prisma as never, settings as never),
  };
}

const MENTOR = "11111111-1111-4111-8111-111111111111";

describe("ReportsService.mentorPayouts", () => {
  it("bounds the month by Riyadh midnight, not UTC midnight", async () => {
    const { service, prisma } = build();
    const report = await service.mentorPayouts({ month: "2026-10" });

    // 2026-10-01 00:00 Riyadh = 2026-09-30 21:00 UTC.
    expect(report.range.from.toISOString()).toBe("2026-09-30T21:00:00.000Z");
    expect(report.range.to.toISOString()).toBe("2026-10-31T21:00:00.000Z");
    const params = prisma.$queryRaw.mock.calls[0]!.slice(1);
    expect(params.filter((p) => p instanceof Date)).toHaveLength(6);
  });

  it("rolls December over into the next January", async () => {
    const { service } = build();
    const report = await service.mentorPayouts({ month: "2026-12" });
    expect(report.range.to.toISOString()).toBe("2026-12-31T21:00:00.000Z");
  });

  it("reports the first month in Riyadh time (late-evening UTC is next month)", async () => {
    const { service } = build({ firstPaidAt: new Date("2026-08-31T22:30:00.000Z") });
    expect((await service.mentorPayouts({ month: "2026-10" })).firstMonth).toBe("2026-09");
  });

  it("has no first month when nothing was ever sold", async () => {
    const { service } = build({ firstPaidAt: null });
    expect((await service.mentorPayouts({ month: "2026-10" })).firstMonth).toBeNull();
  });

  it("names mentors, labels the platform bucket and sorts by this month's share", async () => {
    const { service } = build({
      rows: [
        { mentorId: null, monthSales: 1, monthRevenue: 100, monthShare: 0, totalSales: 4, totalRevenue: 400, totalShare: 0 },
        { mentorId: MENTOR, monthSales: 2, monthRevenue: 500.005, monthShare: 200.004, totalSales: 9, totalRevenue: 1800, totalShare: 720 },
        { mentorId: "22222222-2222-4222-8222-222222222222", monthSales: 0, monthRevenue: 0, monthShare: 0, totalSales: 3, totalRevenue: 900, totalShare: 360 },
      ],
      users: [{ id: MENTOR, fullName: "سارة", email: "sara@etra.test" }],
    });
    const report = await service.mentorPayouts({ month: "2026-10" });

    expect(report.items.map((row) => row.name)).toEqual(["سارة", "مرشد محذوف", "المنصة"]);
    expect(report.items[0]).toMatchObject({ monthShare: 200, totalShare: 720, email: "sara@etra.test" });
    expect(report.totals).toEqual({
      monthSales: 3,
      monthRevenue: 600.01,
      monthShare: 200,
      monthPlatformShare: 400,
      totalSales: 16,
      totalRevenue: 3100,
      totalShare: 1080,
    });
  });
});

describe("ReportsService.mentorSales", () => {
  function salesService(rows: unknown[] = []) {
    const prisma = {
      user: { findFirst: vi.fn().mockResolvedValue({ id: MENTOR, fullName: "سارة", email: "sara@etra.test", deletedAt: null }) },
      payment: {
        aggregate: vi
          .fn()
          .mockResolvedValueOnce({ _sum: { amount: 750.5, mentorShareAmount: 300.2, discountAmount: 50, studentDiscountAmount: 10 }, _count: { _all: 3 } })
          .mockResolvedValueOnce({ _sum: { amount: 100, mentorShareAmount: 40 }, _count: { _all: 1 } }),
        groupBy: vi.fn().mockResolvedValue([
          { courseId: "c1", _sum: { amount: 250.5, mentorShareAmount: 100.2 }, _count: { _all: 1 } },
          { courseId: "c2", _sum: { amount: 500, mentorShareAmount: 200 }, _count: { _all: 2 } },
        ]),
        findMany: vi.fn().mockResolvedValue(rows),
        count: vi.fn().mockResolvedValue(rows.length),
      },
      course: { findMany: vi.fn().mockResolvedValue([{ id: "c1", title: "أ" }, { id: "c2", title: "ب" }]) },
    };
    return { prisma, service: new ReportsService(prisma as never, { get: vi.fn() } as never) };
  }

  it("filters by the Riyadh month and summarises paid sales only", async () => {
    const { service, prisma } = salesService();
    const report = await service.mentorSales(MENTOR, { month: "2026-10", page: 2, pageSize: 25 });

    const where = prisma.payment.findMany.mock.calls[0]![0].where;
    expect(where.paidAt.gte.toISOString()).toBe("2026-09-30T21:00:00.000Z");
    expect(where.status).toEqual({ in: ["PAID", "REFUNDED"] });
    expect(prisma.payment.findMany.mock.calls[0]![0].skip).toBe(25);
    expect(report.summary).toEqual({
      sales: 3, revenue: 750.5, share: 300.2, platformShare: 450.3, discounts: 60,
      refundedCount: 1, refundedAmount: 100, refundedShare: 40,
    });
    expect(report.courses.map((row) => row.title)).toEqual(["ب", "أ"]);
  });

  it("covers all time when no month is given and maps buyers and timestamps", async () => {
    const { service, prisma } = salesService([
      {
        id: "p1", status: "PAID", provider: "STREAMPAY", amount: 340, originalAmount: 400, discountAmount: 40,
        studentDiscountAmount: 20, mentorSharePctSnapshot: 40, mentorShareAmount: 136,
        paidAt: new Date("2026-10-05T09:15:00.000Z"), refundedAt: null,
        user: { id: "u1", fullName: "نورة", email: "noura@etra.test" }, course: { id: "c1", title: "أ" }, coupon: { code: "ETRA10" },
      },
    ]);
    const report = await service.mentorSales(MENTOR, { page: 1, pageSize: 25 });

    expect(prisma.payment.findMany.mock.calls[0]![0].where.paidAt).toEqual({ not: null });
    expect(report.month).toBeNull();
    expect(report.rows[0]).toEqual({
      id: "p1", status: "PAID", provider: "STREAMPAY", studentId: "u1", studentName: "نورة", studentEmail: "noura@etra.test",
      courseTitle: "أ", amount: 340, listPrice: 400, discount: 60, couponCode: "ETRA10", sharePct: 40, share: 136,
      paidAt: "2026-10-05T09:15:00.000Z", refundedAt: null,
    });
    expect(report.totalPages).toBe(1);
  });
});

describe("ReportsService.mentorMonthlyHistory", () => {
  it("returns months newest first with exact totals", async () => {
    const { service } = build({
      rows: [],
      users: [{ id: MENTOR, fullName: "سارة", email: "sara@etra.test" }],
    });
    const { prisma } = { prisma: (service as unknown as { prisma: { $queryRaw: ReturnType<typeof vi.fn> } }).prisma };
    prisma.$queryRaw.mockResolvedValue([
      { key: "2026-10", sales: 2, revenue: 500, share: 200 },
      { key: "2026-09", sales: 1, revenue: 250.5, share: 100.2 },
    ]);
    const history = await service.mentorMonthlyHistory(MENTOR);

    expect(history.mentor?.fullName).toBe("سارة");
    expect(history.months.map((row) => row.month)).toEqual(["2026-10", "2026-09"]);
    expect(history.totals).toEqual({ sales: 3, revenue: 750.5, share: 300.2 });
  });

  it("returns an empty history for a mentor who never sold", async () => {
    const { service } = build();
    const history = await service.mentorMonthlyHistory(MENTOR);
    expect(history).toEqual({ mentor: null, months: [], totals: { sales: 0, revenue: 0, share: 0 } });
  });
});
