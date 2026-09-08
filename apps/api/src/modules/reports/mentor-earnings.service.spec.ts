import { afterEach, describe, expect, it, vi } from "vitest";
import { ReportsService } from "./reports.service";

afterEach(() => vi.useRealTimers());

/** أغسطس ٢٠٢٦ هو «الشهر الجاري» في كل ما يلي. */
const NOW = new Date("2026-08-29T12:00:00.000Z");

function build(options?: {
  buckets?: Array<{ key: string; value: number }>;
  totalShare?: number | null;
  rows?: unknown[];
  count?: number;
}) {
  const prisma = {
    payment: {
      findMany: vi.fn().mockResolvedValue(
        options?.rows ?? [
          {
            id: "payment-1",
            amount: 500,
            mentorShareAmount: 200,
            paidAt: new Date("2026-08-10T12:00:00.000Z"),
            user: { fullName: "سارة" },
            course: { title: "هندسة الواجهات" },
          },
          {
            id: "payment-2",
            amount: 250,
            mentorShareAmount: 100,
            paidAt: new Date("2026-07-10T12:00:00.000Z"),
            user: { fullName: "محمد" },
            course: { title: "واجهات API" },
          },
        ],
      ),
      count: vi.fn().mockResolvedValue(options?.count ?? 2),
      aggregate: vi.fn().mockResolvedValue({
        _sum: {
          mentorShareAmount:
            options?.totalShare === undefined ? 300 : options.totalShare,
        },
      }),
    },
    $queryRaw: vi.fn().mockResolvedValue(
      options?.buckets ?? [
        { key: "2026-08", value: 200 },
        { key: "2026-07", value: 100 },
      ],
    ),
  };
  const settings = { get: vi.fn().mockResolvedValue(40) };
  return {
    prisma,
    service: new ReportsService(prisma as never, settings as never),
  };
}

describe("ReportsService.mentorEarnings", () => {
  it("uses the transaction-time mentor and share snapshot", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { service, prisma } = build();

    const result = await service.mentorEarnings("mentor-1", {
      page: 1,
      pageSize: 20,
    });

    expect(result).toMatchObject({
      monthAmount: 200,
      totalAmount: 300,
      sharePct: 40,
    });
    expect(result.rows).toEqual([
      expect.objectContaining({
        id: "payment-1",
        grossAmount: 500,
        shareAmount: 200,
      }),
      expect.objectContaining({
        id: "payment-2",
        grossAmount: 250,
        shareAmount: 100,
      }),
    ]);
    expect(result.series).toHaveLength(6);
    expect(prisma.payment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: "PAID", type: "ONE_TIME" }),
      }),
    );
    expect(prisma.payment.findMany.mock.calls[0]?.[0].where).toMatchObject({
      earningMentorId: "mentor-1",
    });
  });

  /**
   * الإجمالي والشهر والمنحنى نطاقها ثابت لا يتبع الصفحة — وإلا انكمش
   * «إجمالي الأرباح» كلّما قلّب المرشد صفحاته.
   */
  it("لا يتأثّر الإجمالي ولا الشهر ولا المنحنى بالصفحة المطلوبة", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { service, prisma } = build({ count: 53 });

    const first = await service.mentorEarnings("mentor-1", {
      page: 1,
      pageSize: 20,
    });
    const third = await service.mentorEarnings("mentor-1", {
      page: 3,
      pageSize: 20,
    });

    expect(third.totalAmount).toBe(first.totalAmount);
    expect(third.monthAmount).toBe(first.monthAmount);
    expect(third.series).toEqual(first.series);

    // التجميعتان لا تحملان صفحةً أصلاً.
    expect(prisma.payment.aggregate.mock.calls[0]?.[0]).not.toHaveProperty(
      "skip",
    );
    expect(prisma.payment.aggregate.mock.calls[0]?.[0]).not.toHaveProperty(
      "take",
    );
  });

  it("يرقّم rows داخل القاعدة ويُرفق مرافقات الصفحة", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { service, prisma } = build({ count: 53 });

    const page = await service.mentorEarnings("mentor-1", {
      page: 3,
      pageSize: 20,
    });

    const args = prisma.payment.findMany.mock.calls[0]?.[0];
    expect(args.skip).toBe(40);
    expect(args.take).toBe(20);
    // ترتيب ثابت: التاريخ ثم المعرّف فاصلَ تعادل.
    expect(args.orderBy).toEqual([{ paidAt: "desc" }, { id: "desc" }]);

    expect(page.total).toBe(53);
    expect(page.page).toBe(3);
    expect(page.pageSize).toBe(20);
    expect(page.totalPages).toBe(3);
    // الاسم يبقى `rows` لا `items` — العقد القائم.
    expect(Array.isArray(page.rows)).toBe(true);
  });

  /** الشرط الذي كان يُطبَّق في الذاكرة صار في `where` — وإلا نقصت الصفحة. */
  it("يستبعد الدفعات بلا دورة داخل الاستعلام لا بعد الجلب", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { service, prisma } = build();

    await service.mentorEarnings("mentor-1", { page: 1, pageSize: 20 });

    for (const call of [
      prisma.payment.findMany.mock.calls[0]?.[0].where,
      prisma.payment.count.mock.calls[0]?.[0].where,
      prisma.payment.aggregate.mock.calls[0]?.[0].where,
    ]) {
      expect(call).toMatchObject({
        status: "PAID",
        type: "ONE_TIME",
        earningMentorId: "mentor-1",
        courseId: { not: null },
      });
    }
  });

  it("يقرأ الشهر الجاري من دلاء المنحنى نفسها", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { service } = build({
      buckets: [{ key: "2026-08", value: 777.77 }],
      totalShare: 999.99,
    });

    const result = await service.mentorEarnings("mentor-1", {
      page: 1,
      pageSize: 20,
    });

    expect(result.monthAmount).toBe(777.77);
    // آخر عمود في المنحنى هو الشهر الجاري نفسه — لا رقمان مختلفان.
    expect(result.series.at(-1)?.value).toBe(777.77);
    expect(result.totalAmount).toBe(999.99);
  });

  it("يُظهر صفراً لشهر بلا مبيعات بدل أن يُسقطه من المنحنى", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { service } = build({ buckets: [], totalShare: null });

    const result = await service.mentorEarnings("mentor-1", {
      page: 1,
      pageSize: 20,
    });

    expect(result.series).toHaveLength(6);
    expect(result.series.every((entry) => entry.value === 0)).toBe(true);
    expect(result.monthAmount).toBe(0);
    expect(result.totalAmount).toBe(0);
  });
});
