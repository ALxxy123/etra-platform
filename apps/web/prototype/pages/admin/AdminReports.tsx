import { useMemo, useState } from "react";
import { BadgePercent, ChartColumn, CheckCircle2, Hourglass, ReceiptText, Undo2, UserPlus, Wallet } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "../../components/Button/Button";
import { Card } from "../../components/Card/Card";
import { Container } from "../../components/Container/Container";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { StatCard } from "../../components/StatCard/StatCard";
import { Table } from "../../components/Table/Table";
import type { ResourceState } from "../../lib/backendResource";
import { formatArCurrencyText, formatArNumber } from "../../lib/formatAr";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import { AdminEmpty, bucketLabel } from "./shared";
import type { RevenuePoint, TopCourseRow } from "./shared";

type ReportOverview = {
  revenue: number;
  orders: number;
  averageOrderValue: number;
  discountGiven: number;
  refundedAmount: number;
  refundedCount: number;
  newCustomers: number;
  revenueChangePct: number | null;
  ordersChangePct: number | null;
  conversionRatePct: number;
  paymentStatusCounts: {
    paid: number;
    pending: number;
    failed: number;
    refunded: number;
  };
};

type CouponReportRow = {
  couponId: string | null;
  code: string;
  usesInRange: number;
  revenue: number;
  discountGiven: number;
};

type CouponReport = {
  items: CouponReportRow[];
  totalDiscountGiven: number;
  totalRevenueWithCoupon: number;
};

const EMPTY_OVERVIEW: ReportOverview = {
  revenue: 0,
  orders: 0,
  averageOrderValue: 0,
  discountGiven: 0,
  refundedAmount: 0,
  refundedCount: 0,
  newCustomers: 0,
  revenueChangePct: null,
  ordersChangePct: null,
  conversionRatePct: 0,
  paymentStatusCounts: { paid: 0, pending: 0, failed: 0, refunded: 0 },
};

const EMPTY_SERIES: RevenuePoint[] = [];

const EMPTY_TOP_COURSES: TopCourseRow[] = [];

const EMPTY_COUPON_REPORT: CouponReport = {
  items: [],
  totalDiscountGiven: 0,
  totalRevenueWithCoupon: 0,
};

const REPORT_RANGES = [
  { days: 7, label: "آخر ٧ أيام", granularity: "day" },
  { days: 30, label: "آخر ٣٠ يوماً", granularity: "day" },
  { days: 90, label: "آخر ٣ أشهر", granularity: "week" },
  { days: 365, label: "آخر سنة", granularity: "month" },
] as const;

type ReportRange = (typeof REPORT_RANGES)[number];

/** نمو من صفر لا نسبة له — الـAPI يرسل null، فنعرضه «جديد» بلا اتجاه كاذب. */
function changeTrend(
  pct: number | null,
): { direction: "up" | "down"; text: string } | undefined {
  if (pct === null) return undefined;
  const sign = pct > 0 ? "+" : "";
  return {
    direction: pct >= 0 ? "up" : "down",
    text: `${sign}${formatArNumber(pct)}٪ عن الفترة السابقة`,
  };
}

function AdminReportResourceState<T>({
  state,
  onRetry,
}: {
  state: ResourceState<T>;
  onRetry: () => void;
}) {
  return (
    <Container>
      <PageHeader title="التقارير" />
      <DashboardResourceState
        state={state}
        emptyTitle="لا توجد بيانات للتقرير"
        onRetry={onRetry}
      >
        {() => null}
      </DashboardResourceState>
    </Container>
  );
}

export function AdminReports() {
  const [range, setRange] = useState<ReportRange>(REPORT_RANGES[1]);

  // المدى يُحسب مرة لكل اختيار: تاريخ جديد في كل تصيير يبدّل مسار الطلب
  // بلا نهاية فيدخل الخطّاف في حلقة جلب.
  const query = useMemo(() => {
    const to = new Date();
    const from = new Date(to.getTime() - range.days * 86_400_000);
    return `from=${from.toISOString()}&to=${to.toISOString()}&granularity=${range.granularity}`;
  }, [range.days, range.granularity]);

  const overviewResource = useBackendResource({
    path: `/reports/admin/overview?${query}`,
    initial: EMPTY_OVERVIEW,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل ملخص التقارير",
  });
  const seriesResource = useBackendResource({
    path: `/reports/admin/revenue?${query}`,
    initial: EMPTY_SERIES,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل سلسلة الإيرادات",
  });
  const topCoursesResource = useBackendResource({
    path: `/reports/admin/top-courses?${query}&limit=10`,
    initial: EMPTY_TOP_COURSES,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل تقرير المعسكرات",
  });
  const couponsResource = useBackendResource({
    path: `/reports/admin/coupons?${query}`,
    initial: EMPTY_COUPON_REPORT,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل تقرير الكوبونات",
  });
  const overview = overviewResource.data;
  const series = seriesResource.data;
  const topCourses = topCoursesResource.data;
  const coupons = couponsResource.data;

  const chartData = series.map((point) => ({
    label: bucketLabel(point.bucket, range.granularity),
    revenue: point.revenue,
  }));

  if (overviewResource.status !== "success")
    return (
      <AdminReportResourceState
        state={overviewResource}
        onRetry={overviewResource.retry}
      />
    );
  if (seriesResource.status !== "success")
    return (
      <AdminReportResourceState
        state={seriesResource}
        onRetry={seriesResource.retry}
      />
    );
  if (topCoursesResource.status !== "success")
    return (
      <AdminReportResourceState
        state={topCoursesResource}
        onRetry={topCoursesResource.retry}
      />
    );
  if (couponsResource.status !== "success")
    return (
      <AdminReportResourceState
        state={couponsResource}
        onRetry={couponsResource.retry}
      />
    );
  return (
    <Container>
      <PageHeader
        title="التقارير"
        actions={
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {REPORT_RANGES.map((option) => (
              <Button
                key={option.days}
                size="sm"
                variant={option.days === range.days ? "primary" : "ghost"}
                onClick={() => setRange(option)}
              >
                {option.label}
              </Button>
            ))}
          </div>
        }
      />

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, 1fr)",
          gap: 16,
        }}
        className="dash-grid-4"
      >
        <StatCard
          icon={<Wallet size={18} strokeWidth={1.8} aria-hidden />}
          label="الإيراد"
          value={<SaudiRiyalAmount amount={overview.revenue} />}
          trend={changeTrend(overview.revenueChangePct)}
        />
        <StatCard
          icon={<ReceiptText size={18} strokeWidth={1.8} aria-hidden />}
          label="عدد العمليات"
          value={formatArNumber(overview.orders)}
          trend={changeTrend(overview.ordersChangePct)}
        />
        <StatCard
          icon={<ChartColumn size={18} strokeWidth={1.8} aria-hidden />}
          label="متوسط قيمة العملية"
          value={<SaudiRiyalAmount amount={overview.averageOrderValue} />}
        />
        <StatCard
          icon={<CheckCircle2 size={18} strokeWidth={1.8} aria-hidden />}
          label="نسبة إتمام الدفع"
          value={`${formatArNumber(overview.conversionRatePct)}٪`}
        />
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, 1fr)",
          gap: 16,
          marginTop: 16,
        }}
        className="dash-grid-4"
      >
        <StatCard
          icon={<BadgePercent size={18} strokeWidth={1.8} aria-hidden />}
          label="خصومات ممنوحة"
          value={<SaudiRiyalAmount amount={overview.discountGiven} />}
        />
        <StatCard
          icon={<Undo2 size={18} strokeWidth={1.8} aria-hidden />}
          label="مبالغ مستردّة"
          value={<SaudiRiyalAmount amount={overview.refundedAmount} />}
        />
        <StatCard
          icon={<UserPlus size={18} strokeWidth={1.8} aria-hidden />}
          label="عملاء جدد"
          value={formatArNumber(overview.newCustomers)}
        />
        <StatCard
          icon={<Hourglass size={18} strokeWidth={1.8} aria-hidden />}
          label="مدفوعات معلّقة"
          value={formatArNumber(overview.paymentStatusCounts.pending)}
        />
      </div>

      <Card style={{ marginTop: 24 }}>
        <h2 className="etra-h4">منحنى الإيراد</h2>
        <div style={{ height: 260, marginTop: 12 }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="label" />
              <YAxis />
              <Tooltip
                formatter={(value: number) => formatArCurrencyText(value)}
              />
              <Area
                type="monotone"
                dataKey="revenue"
                stroke="#5234B7"
                fill="#C4B5FD"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        {!chartData.some((point) => point.revenue > 0) ? (
          <AdminEmpty text="لا مبيعات مسجّلة في هذه الفترة." />
        ) : null}
      </Card>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 24,
          marginTop: 24,
        }}
        className="dash-two-col"
      >
        <Card>
          <h2 className="etra-h4">الأكثر مبيعاً</h2>
          <Table
            rowKey={(r) => r.courseId ?? r.title}
            columns={[
              { key: "t", header: "المعسكر", render: (r) => r.title },
              {
                key: "s",
                header: "المبيعات",
                render: (r) => formatArNumber(r.sales),
              },
              {
                key: "r",
                header: "الإيراد",
                render: (r) => <SaudiRiyalAmount amount={r.revenue} />,
              },
            ]}
            rows={topCourses}
          />
          {!topCourses.length ? (
            <AdminEmpty text="لا مبيعات معسكرات في هذه الفترة." />
          ) : null}
        </Card>

        <Card>
          <h2 className="etra-h4">أداء الكوبونات</h2>
          <Table
            rowKey={(r) => r.couponId ?? r.code}
            columns={[
              {
                key: "c",
                header: "الرمز",
                render: (r) => <span dir="ltr">{r.code}</span>,
              },
              {
                key: "u",
                header: "مرات",
                render: (r) => formatArNumber(r.usesInRange),
              },
              {
                key: "d",
                header: "الخصم",
                render: (r) => <SaudiRiyalAmount amount={r.discountGiven} />,
              },
              {
                key: "r",
                header: "الإيراد",
                render: (r) => <SaudiRiyalAmount amount={r.revenue} />,
              },
            ]}
            rows={coupons.items}
          />
          {coupons.items.length ? (
            <p
              className="etra-small"
              style={{ marginTop: 12, fontWeight: 700 }}
            >
              إجمالي الخصومات{" "}
              <SaudiRiyalAmount amount={coupons.totalDiscountGiven} /> مقابل
              إيراد <SaudiRiyalAmount amount={coupons.totalRevenueWithCoupon} />
            </p>
          ) : (
            <AdminEmpty text="لم يُستخدم أي كوبون في هذه الفترة." />
          )}
        </Card>
      </div>
    </Container>
  );
}
