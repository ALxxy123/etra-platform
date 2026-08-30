import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { ReportRangeQuery, TopCoursesQuery } from "@etra/validators";
import { PrismaService } from "../../database/prisma/prisma.service";
import { SettingsService } from "../settings/settings.service";

/**
 * المنطقة الزمنية المرجعية للتقارير. أعمدة التاريخ تُخزَّن UTC، فيوم المبيعات
 * بلا تحويل ينتهي الساعة 3 فجراً بتوقيت الرياض — تقرير «مبيعات اليوم» يصير خاطئاً.
 */
const REPORT_TZ = "Asia/Riyadh";

/** النافذة الافتراضية عند غياب التواريخ: آخر 30 يوماً. */
const DEFAULT_RANGE_DAYS = 30;

type Bucket = { bucket: Date; revenue: number; orders: number };

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** لوحة مؤشرات واحدة تغطي الفترة المطلوبة مع مقارنة بالفترة السابقة. */
  async overview(query: ReportRangeQuery) {
    const { from, to } = resolveRange(query);
    const span = to.getTime() - from.getTime();
    const prevFrom = new Date(from.getTime() - span);

    const [current, previous, refunds, statusCounts, newCustomers] =
      await Promise.all([
        this.sumPaid(from, to),
        this.sumPaid(prevFrom, from),
        this.prisma.payment.aggregate({
          where: { status: "REFUNDED", refundedAt: { gte: from, lt: to } },
          _sum: { amount: true },
          _count: true,
        }),
        this.prisma.payment.groupBy({
          by: ["status"],
          where: { createdAt: { gte: from, lt: to } },
          _count: { _all: true },
        }),
        this.prisma.user.count({
          where: { createdAt: { gte: from, lt: to }, deletedAt: null },
        }),
      ]);

    const counts = Object.fromEntries(
      statusCounts.map((row) => [row.status, row._count._all]),
    ) as Record<string, number>;
    const attempted =
      (counts.PAID ?? 0) + (counts.PENDING ?? 0) + (counts.FAILED ?? 0);

    return {
      range: { from, to },
      revenue: current.revenue,
      orders: current.orders,
      averageOrderValue: current.orders
        ? round2(current.revenue / current.orders)
        : 0,
      discountGiven: current.discount,
      refundedAmount: Number(refunds._sum.amount ?? 0),
      refundedCount: refunds._count,
      newCustomers,
      previous: { revenue: previous.revenue, orders: previous.orders },
      revenueChangePct: pctChange(previous.revenue, current.revenue),
      ordersChangePct: pctChange(previous.orders, current.orders),
      /** نسبة العمليات التي وصلت للدفع من كل ما بُدئ في الفترة */
      conversionRatePct: attempted
        ? round2(((counts.PAID ?? 0) / attempted) * 100)
        : 0,
      paymentStatusCounts: {
        paid: counts.PAID ?? 0,
        pending: counts.PENDING ?? 0,
        failed: counts.FAILED ?? 0,
        refunded: counts.REFUNDED ?? 0,
      },
    };
  }

  /**
   * سلسلة إيرادات مكتملة الفجوات: كل فترة في المدى تظهر ولو بصفر، وإلا
   * رسم الخط قفز فوق الأيام الفارغة وأوحى باستمرار مبيعات لم تحدث.
   */
  async revenueSeries(query: ReportRangeQuery): Promise<Bucket[]> {
    const { from, to } = resolveRange(query);
    const unit = query.granularity;

    // `unit` من enum مغلق في المخطط، لكنه يُحقن في SQL كثابت لا كمعامل،
    // فنمرّره عبر Prisma.raw بعد تقييده بقائمة بيضاء صريحة.
    //
    // ⚠️ في `sales` أدناه: **تحويل واحد** لا اثنان. `paidAt` من نوع timestamptz،
    // فـ`at time zone <tz>` وحده يعطي وقت الرياض المحلي (timestamp بلا منطقة)
    // وهو ما يطابق نوع `series.bucket` وقيمته.
    //
    // كان قبله `at time zone 'UTC' at time zone <tz>`: الأول يعطي UTC ساذجاً
    // صحيحاً، لكن الثاني يُعيد **تفسير** ذلك الساذج على أنه توقيت الرياض،
    // فيرجع timestamptz مزاحاً ٣ ساعات للخلف. فيختلف طرفا الربط نوعاً وقيمةً،
    // ولا يطابق شيئاً، فتظهر كل الإيرادات **صفراً** في الرسم البياني.
    //
    // وبما أن الإزاحة ٣ ساعات، كان اليوم يختلف فقط حين يقع وقت الرياض بين
    // منتصف الليل والثالثة فجراً — عطل كامن يظهر في تلك الساعات وحدها، وهو
    // ما جعله يمرّ في الاختبارات شهوراً ثم يُسقط CI فجأة.
    const truncUnit = Prisma.raw(`'${whitelistUnit(unit)}'`);
    const tz = Prisma.raw(`'${REPORT_TZ}'`);

    return this.prisma.$queryRaw<Bucket[]>`
      with series as (
        select generate_series(
          date_trunc(${truncUnit}, ${from}::timestamptz at time zone ${tz}),
          date_trunc(${truncUnit}, ${to}::timestamptz at time zone ${tz}),
          ('1 ' || ${truncUnit})::interval
        ) as bucket
      ),
      sales as (
        select
          date_trunc(${truncUnit}, "paidAt" at time zone ${tz}) as bucket,
          coalesce(sum(amount), 0)::float8 as revenue,
          count(*)::int as orders
        from payments
        where status = 'PAID' and "paidAt" >= ${from} and "paidAt" < ${to}
        group by 1
      )
      select
        series.bucket,
        coalesce(sales.revenue, 0)::float8 as revenue,
        coalesce(sales.orders, 0)::int as orders
      from series
      left join sales on sales.bucket = series.bucket
      order by series.bucket
    `;
  }

  /** أفضل الدورات مبيعاً في الفترة — بالإيراد لا بعدد العمليات. */
  async topCourses(query: TopCoursesQuery) {
    const { from, to } = resolveRange(query);

    const grouped = await this.prisma.payment.groupBy({
      by: ["courseId"],
      where: {
        status: "PAID",
        type: "ONE_TIME",
        courseId: { not: null },
        paidAt: { gte: from, lt: to },
      },
      _sum: { amount: true },
      _count: { _all: true },
      orderBy: { _sum: { amount: "desc" } },
      take: query.limit,
    });

    const courseIds = grouped
      .map((row) => row.courseId)
      .filter((id): id is string => id !== null);
    const courses = await this.prisma.course.findMany({
      where: { id: { in: courseIds } },
      select: { id: true, title: true, slug: true, price: true },
    });
    const byId = new Map(courses.map((c) => [c.id, c]));

    return grouped.map((row) => ({
      courseId: row.courseId,
      title: byId.get(row.courseId!)?.title ?? "دورة محذوفة",
      slug: byId.get(row.courseId!)?.slug ?? null,
      revenue: Number(row._sum.amount ?? 0),
      sales: row._count._all,
    }));
  }

  /** صحّة الاشتراكات: التوزيع الحالي + الإيراد الشهري المتكرر (MRR). */
  async subscriptions(query: ReportRangeQuery) {
    const { from, to } = resolveRange(query);

    const [byStatus, byPlan, newInRange, cancelledInRange, renewals] =
      await Promise.all([
        this.prisma.subscription.groupBy({
          by: ["status"],
          _count: { _all: true },
        }),
        this.prisma.subscription.groupBy({
          by: ["plan"],
          where: { status: "ACTIVE" },
          _count: { _all: true },
          _sum: { amount: true },
        }),
        this.prisma.subscription.count({
          where: { createdAt: { gte: from, lt: to } },
        }),
        this.prisma.subscription.count({
          where: { cancelledAt: { gte: from, lt: to } },
        }),
        this.prisma.payment.aggregate({
          where: {
            status: "PAID",
            type: "SUBSCRIPTION",
            paidAt: { gte: from, lt: to },
            metadata: { path: ["renewal"], equals: true },
          },
          _sum: { amount: true },
          _count: true,
        }),
      ]);

    // الخطة السنوية تُقسَّم على 12 لتوحيد وحدة القياس الشهرية
    const mrr = byPlan.reduce((total, row) => {
      const amount = Number(row._sum.amount ?? 0);
      return total + (row.plan === "YEARLY" ? amount / 12 : amount);
    }, 0);

    const active =
      byStatus.find((row) => row.status === "ACTIVE")?._count._all ?? 0;

    return {
      range: { from, to },
      byStatus: Object.fromEntries(
        byStatus.map((row) => [row.status, row._count._all]),
      ),
      byPlan: byPlan.map((row) => ({
        plan: row.plan,
        count: row._count._all,
        revenue: Number(row._sum.amount ?? 0),
      })),
      activeCount: active,
      mrr: round2(mrr),
      newInRange,
      cancelledInRange,
      /** نسبة الإلغاء إلى قاعدة المشتركين النشطين في نهاية الفترة */
      churnRatePct:
        active + cancelledInRange > 0
          ? round2((cancelledInRange / (active + cancelledInRange)) * 100)
          : 0,
      renewalRevenue: Number(renewals._sum.amount ?? 0),
      renewalCount: renewals._count,
    };
  }

  /** أداء الكوبونات: كم خصمت وكم إيراداً جلبت. */
  async coupons(query: ReportRangeQuery) {
    const { from, to } = resolveRange(query);

    const grouped = await this.prisma.payment.groupBy({
      by: ["couponId"],
      where: {
        status: "PAID",
        couponId: { not: null },
        paidAt: { gte: from, lt: to },
      },
      _sum: { amount: true, discountAmount: true },
      _count: { _all: true },
      orderBy: { _sum: { discountAmount: "desc" } },
      take: 50,
    });

    const couponIds = grouped
      .map((row) => row.couponId)
      .filter((id): id is string => id !== null);
    const coupons = await this.prisma.coupon.findMany({
      where: { id: { in: couponIds } },
      select: {
        id: true,
        code: true,
        type: true,
        value: true,
        isActive: true,
        maxRedemptions: true,
        redemptionCount: true,
      },
    });
    const byId = new Map(coupons.map((c) => [c.id, c]));

    const rows = grouped.map((row) => {
      const coupon = byId.get(row.couponId!);
      return {
        couponId: row.couponId,
        code: coupon?.code ?? "كوبون محذوف",
        type: coupon?.type ?? null,
        value: coupon ? Number(coupon.value) : null,
        isActive: coupon?.isActive ?? false,
        redemptionCount: coupon?.redemptionCount ?? 0,
        maxRedemptions: coupon?.maxRedemptions ?? null,
        usesInRange: row._count._all,
        revenue: Number(row._sum.amount ?? 0),
        discountGiven: Number(row._sum.discountAmount ?? 0),
      };
    });

    return {
      range: { from, to },
      items: rows,
      totalDiscountGiven: round2(
        rows.reduce((sum, row) => sum + row.discountGiven, 0),
      ),
      totalRevenueWithCoupon: round2(
        rows.reduce((sum, row) => sum + row.revenue, 0),
      ),
    };
  }

  /**
   * إيراد كل مرشد من دوراته، وحصّته حسب النسبة المضبوطة في الإعدادات.
   * النسبة قابلة للتغيير من اللوحة، فالصفحة لا تعرض رقماً مكتوباً في الكود.
   */
  async mentorRevenue(query: ReportRangeQuery) {
    const { from, to } = resolveRange(query);
    const currentSharePct = await this.settings.get("finance.mentorSharePct");
    const payments = await this.prisma.payment.findMany({
      where: {
        status: "PAID",
        type: "ONE_TIME",
        courseId: { not: null },
        paidAt: { gte: from, lt: to },
      },
      select: {
        amount: true,
        mentorShareAmount: true,
        earningMentorId: true,
        courseId: true,
      },
    });
    const mentorIds = [
      ...new Set(
        payments
          .map((payment) => payment.earningMentorId)
          .filter((id): id is string => id !== null),
      ),
    ];
    const mentors = await this.prisma.user.findMany({
      where: { id: { in: mentorIds }, deletedAt: null },
      select: { id: true, fullName: true, email: true },
    });
    const byMentor = new Map(mentors.map((mentor) => [mentor.id, mentor]));

    // دورات بلا منشئ (استُوردت أو حُذف حسابه) تُجمع تحت «المنصة» بدل إسقاطها
    const totals = new Map<
      string,
      {
        name: string;
        email: string | null;
        revenue: number;
        mentorShare: number;
        sales: number;
        courses: Set<string>;
      }
    >();

    for (const payment of payments) {
      const mentor = payment.earningMentorId
        ? byMentor.get(payment.earningMentorId)
        : undefined;
      const key = payment.earningMentorId ?? "platform";
      const entry = totals.get(key) ?? {
        name:
          mentor?.fullName ?? (key === "platform" ? "المنصة" : "مرشد محذوف"),
        email: mentor?.email ?? null,
        revenue: 0,
        mentorShare: 0,
        sales: 0,
        courses: new Set<string>(),
      };
      entry.revenue += Number(payment.amount);
      entry.mentorShare += Number(payment.mentorShareAmount ?? 0);
      entry.sales += 1;
      if (payment.courseId) entry.courses.add(payment.courseId);
      totals.set(key, entry);
    }

    const items = [...totals.entries()]
      .map(([mentorId, entry]) => ({
        mentorId: mentorId === "platform" ? null : mentorId,
        name: entry.name,
        email: entry.email,
        courses: entry.courses.size,
        sales: entry.sales,
        revenue: round2(entry.revenue),
        mentorShare: round2(entry.mentorShare),
        platformShare: round2(entry.revenue - entry.mentorShare),
      }))
      .sort((a, b) => b.revenue - a.revenue);

    return {
      range: { from, to },
      mentorSharePct: currentSharePct,
      items,
      totalRevenue: round2(items.reduce((sum, row) => sum + row.revenue, 0)),
      totalMentorShare: round2(
        items.reduce((sum, row) => sum + row.mentorShare, 0),
      ),
    };
  }

  async mentorEarnings(mentorId: string) {
    const currentSharePct = await this.settings.get("finance.mentorSharePct");
    const now = new Date();
    const firstSeriesMonth = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1),
    );
    const payments = await this.prisma.payment.findMany({
      where: {
        status: "PAID",
        type: "ONE_TIME",
        paidAt: { not: null },
        earningMentorId: mentorId,
      },
      orderBy: { paidAt: "desc" },
      select: {
        id: true,
        amount: true,
        mentorShareAmount: true,
        paidAt: true,
        user: { select: { fullName: true } },
        course: { select: { title: true } },
      },
    });

    const rows = payments
      .filter(
        (
          payment,
        ): payment is typeof payment & {
          paidAt: Date;
          course: { title: string };
        } => payment.paidAt !== null && payment.course !== null,
      )
      .map((payment) => {
        const grossAmount = Number(payment.amount);
        return {
          id: payment.id,
          studentName: payment.user.fullName,
          courseTitle: payment.course.title,
          grossAmount,
          shareAmount: Number(payment.mentorShareAmount ?? 0),
          paidAt: payment.paidAt.toISOString(),
        };
      });

    const series = Array.from({ length: 6 }, (_, index) => {
      const month = new Date(
        Date.UTC(
          firstSeriesMonth.getUTCFullYear(),
          firstSeriesMonth.getUTCMonth() + index,
          1,
        ),
      );
      const key = reportMonthKey(month);
      return {
        month: new Intl.DateTimeFormat("ar-SA", {
          month: "short",
          timeZone: REPORT_TZ,
        }).format(month),
        key,
        value: round2(
          rows
            .filter((row) => reportMonthKey(new Date(row.paidAt)) === key)
            .reduce((sum, row) => sum + row.shareAmount, 0),
        ),
      };
    });

    const currentMonth = reportMonthKey(now);
    return {
      monthAmount: round2(
        rows
          .filter(
            (row) => reportMonthKey(new Date(row.paidAt)) === currentMonth,
          )
          .reduce((sum, row) => sum + row.shareAmount, 0),
      ),
      totalAmount: round2(rows.reduce((sum, row) => sum + row.shareAmount, 0)),
      sharePct: currentSharePct,
      series: series.map(({ key: _key, ...entry }) => entry),
      rows,
    };
  }

  private async sumPaid(from: Date, to: Date) {
    const result = await this.prisma.payment.aggregate({
      where: { status: "PAID", paidAt: { gte: from, lt: to } },
      _sum: { amount: true, discountAmount: true },
      _count: true,
    });
    return {
      revenue: Number(result._sum.amount ?? 0),
      discount: Number(result._sum.discountAmount ?? 0),
      orders: result._count,
    };
  }
}

function reportMonthKey(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    timeZone: REPORT_TZ,
  }).formatToParts(value);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  return `${year}-${month}`;
}

function resolveRange(query: ReportRangeQuery): { from: Date; to: Date } {
  const to = query.to ?? new Date();
  const from =
    query.from ?? new Date(to.getTime() - DEFAULT_RANGE_DAYS * 86_400_000);
  return { from, to };
}

/** الوحدة تُلصق في SQL نصاً — القائمة البيضاء هي ما يمنع الحقن. */
function whitelistUnit(unit: string): "day" | "week" | "month" {
  if (unit === "week" || unit === "month") return unit;
  return "day";
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function pctChange(before: number, after: number): number | null {
  if (before === 0) return after === 0 ? 0 : null; // نمو من صفر لا نسبة له
  return round2(((after - before) / before) * 100);
}
