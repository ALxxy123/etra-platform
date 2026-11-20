import { useMemo, useState } from "react";
import { Award, BadgePercent, CalendarCheck, ChartColumn, CheckCircle2, GraduationCap, Hourglass, PlayCircle, ReceiptText, Timer, Undo2, UserPlus, Users, Wallet } from "lucide-react";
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

/** رحلة ما بعد الشراء — مقروءة من جداول التعلّم لا من أحداث قياس خارجية. */
type LearningCourseRow = {
  courseId: string;
  title: string;
  slug: string | null;
  enrolled: number;
  started: number;
  completed: number;
  completionRatePct: number;
};

type LearningReport = {
  activation: {
    windowHours: number;
    paidLearners: number;
    startedAnyTime: number;
    activatedInWindow: number;
    activationRatePct: number;
  };
  completion: {
    enrolled: number;
    started: number;
    completed: number;
    completionRatePct: number;
    certificatesIssued: number;
  };
  engagement: { activeLearners: number; lessonsCompleted: number };
  attendance: {
    sessionsHeld: number;
    seatsEligible: number;
    seatsAttended: number;
    attendanceRatePct: number;
  };
  review: {
    reviewed: number;
    medianHours: number | null;
    p90Hours: number | null;
    pending: number;
    oldestPendingHours: number | null;
  };
  courses: LearningCourseRow[];
};

const EMPTY_LEARNING: LearningReport = {
  activation: {
    windowHours: 48,
    paidLearners: 0,
    startedAnyTime: 0,
    activatedInWindow: 0,
    activationRatePct: 0,
  },
  completion: {
    enrolled: 0,
    started: 0,
    completed: 0,
    completionRatePct: 0,
    certificatesIssued: 0,
  },
  engagement: { activeLearners: 0, lessonsCompleted: 0 },
  attendance: {
    sessionsHeld: 0,
    seatsEligible: 0,
    seatsAttended: 0,
    attendanceRatePct: 0,
  },
  review: {
    reviewed: 0,
    medianHours: null,
    p90Hours: null,
    pending: 0,
    oldestPendingHours: null,
  },
  courses: [],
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

/**
 * زمنٌ لا يعرفه الخادم يبقى شرطة — لا صفراً. صفر ساعة يُقرأ «يُراجَع فوراً»
 * وهو أبعد ما يكون عن «لا تسليم مُراجَع بعد».
 */
function hoursText(value: number | null): string {
  if (value === null) return "—";
  if (value < 1) return `${formatArNumber(Math.round(value * 60))} دقيقة`;
  if (value < 48) return `${formatArNumber(value)} ساعة`;
  return `${formatArNumber(Math.round(value / 24))} يوم`;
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
  // محجوز للأدمن في الخادم (`@Roles(ADMIN)`)، و`DashboardLayout` يحوّل كل دور
  // آخر إلى لوحته قبل الوصول إلى هنا — فحصٌ ثالث في الشاشة كان سيبقى ميتاً.
  const learningResource = useBackendResource({
    path: `/reports/admin/learning?${query}&limit=10`,
    initial: EMPTY_LEARNING,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل تقرير رحلة التعلّم",
  });
  const overview = overviewResource.data;
  const series = seriesResource.data;
  const topCourses = topCoursesResource.data;
  const coupons = couponsResource.data;
  const learning = learningResource.data;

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
          label="عمليات مدفوعة"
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
          label="مبالغ مستردّة (غير محسوبة في الإيراد)"
          value={<SaudiRiyalAmount amount={overview.refundedAmount} />}
        />
        <StatCard
          icon={<UserPlus size={18} strokeWidth={1.8} aria-hidden />}
          // الخادم يعدّ **كل حساب سُجّل** في الفترة لا من دفع: «عملاء جدد ٧٠»
          // بجوار «٣٠ عملية مدفوعة» كان تناقضاً ظاهراً.
          label="حسابات جديدة"
          value={formatArNumber(overview.newCustomers)}
        />
        <StatCard
          icon={<Hourglass size={18} strokeWidth={1.8} aria-hidden />}
          label="دفعات معلّقة بدأت في الفترة"
          value={formatArNumber(overview.paymentStatusCounts.pending)}
        />
      </div>

      <Card style={{ marginTop: 24 }}>
        <h2 className="etra-h4">منحنى الإيراد</h2>
        {/* ‏SVG داخل سياق RTL يقلب ارتساء نصوص المحور فتركب أرقامُه خطَّه. */}
        <div style={{ height: 260, marginTop: 12 }} dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="label" />
              <YAxis
                tickFormatter={(value: number) => formatArNumber(Number(value))}
                width={48}
              />
              <Tooltip
                contentStyle={{ direction: "rtl" }}
                formatter={(value) => formatArCurrencyText(Number(value ?? 0))}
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
                key: "gifts",
                header: "الإهداءات",
                render: (r) => r.giftSales === undefined ? "—" : formatArNumber(r.giftSales),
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

      {/* قسم مستقلّ عن أقسام المال: فشله لا يُفرغ الصفحة، لأن التقرير المالي
          فوقه صالحٌ سواء وصل هذا أم لا. */}
      <section style={{ marginTop: 32 }}>
          <h2 className="etra-h4" style={{ marginBottom: 4 }}>
            رحلة التعلّم
          </h2>
          <p className="etra-small" style={{ marginBottom: 16, opacity: 0.75 }}>
            ما يحدث بعد الشراء — مقروء من سجلّات التقدّم والحضور والمراجعة.
          </p>

          {learningResource.status !== "success" ? (
            <Card>
              <DashboardResourceState
                state={learningResource}
                emptyTitle="لا بيانات تعلّم في هذه الفترة"
                onRetry={learningResource.retry}
              >
                {() => null}
              </DashboardResourceState>
            </Card>
          ) : (
            <>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(4, 1fr)",
                  gap: 16,
                }}
                className="dash-grid-4"
              >
                <StatCard
                  icon={<PlayCircle size={18} strokeWidth={1.8} aria-hidden />}
                  label={`تفعيل خلال ${formatArNumber(learning.activation.windowHours)} ساعة`}
                  value={`${formatArNumber(learning.activation.activationRatePct)}٪`}
                  trend={
                    learning.activation.paidLearners
                      ? {
                          direction: "up",
                          text: `${formatArNumber(learning.activation.activatedInWindow)} من ${formatArNumber(learning.activation.paidLearners)} دافع`,
                        }
                      : undefined
                  }
                />
                <StatCard
                  icon={<GraduationCap size={18} strokeWidth={1.8} aria-hidden />}
                  label="نسبة الإكمال"
                  value={`${formatArNumber(learning.completion.completionRatePct)}٪`}
                  trend={
                    learning.completion.started
                      ? {
                          direction: "up",
                          text: `${formatArNumber(learning.completion.completed)} من ${formatArNumber(learning.completion.started)} بدؤوا`,
                        }
                      : undefined
                  }
                />
                <StatCard
                  icon={<CalendarCheck size={18} strokeWidth={1.8} aria-hidden />}
                  label="حضور الجلسات"
                  value={`${formatArNumber(learning.attendance.attendanceRatePct)}٪`}
                  trend={
                    learning.attendance.sessionsHeld
                      ? {
                          direction: "up",
                          text: `${formatArNumber(learning.attendance.sessionsHeld)} جلسة منعقدة`,
                        }
                      : undefined
                  }
                />
                <StatCard
                  icon={<Timer size={18} strokeWidth={1.8} aria-hidden />}
                  label="وسيط زمن المراجعة"
                  value={hoursText(learning.review.medianHours)}
                  trend={
                    learning.review.p90Hours !== null
                      ? {
                          direction:
                            learning.review.p90Hours > 48 ? "down" : "up",
                          text: `الأبطأ ١٠٪: ${hoursText(learning.review.p90Hours)}`,
                        }
                      : undefined
                  }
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
                  icon={<Users size={18} strokeWidth={1.8} aria-hidden />}
                  label="طلاب نشطون"
                  value={formatArNumber(learning.engagement.activeLearners)}
                />
                <StatCard
                  icon={<CheckCircle2 size={18} strokeWidth={1.8} aria-hidden />}
                  label="دروس أُكملت"
                  value={formatArNumber(learning.engagement.lessonsCompleted)}
                />
                <StatCard
                  icon={<Award size={18} strokeWidth={1.8} aria-hidden />}
                  label="شهادات صدرت"
                  value={formatArNumber(learning.completion.certificatesIssued)}
                />
                <StatCard
                  icon={<Hourglass size={18} strokeWidth={1.8} aria-hidden />}
                  label="تسليمات تنتظر مراجعة"
                  value={formatArNumber(learning.review.pending)}
                  trend={
                    learning.review.oldestPendingHours !== null
                      ? {
                          direction:
                            learning.review.oldestPendingHours > 72
                              ? "down"
                              : "up",
                          text: `أقدمها منذ ${hoursText(learning.review.oldestPendingHours)}`,
                        }
                      : undefined
                  }
                />
              </div>

              <Card style={{ marginTop: 24 }}>
                <h3 className="etra-h4">التسرّب حسب المعسكر</h3>
                <Table
                  rowKey={(r) => r.courseId}
                  columns={[
                    { key: "t", header: "المعسكر", render: (r) => r.title },
                    {
                      key: "e",
                      header: "سجّلوا",
                      render: (r) => formatArNumber(r.enrolled),
                    },
                    {
                      key: "s",
                      header: "بدؤوا",
                      render: (r) => formatArNumber(r.started),
                    },
                    {
                      key: "c",
                      header: "أكملوا",
                      render: (r) => formatArNumber(r.completed),
                    },
                    {
                      key: "p",
                      header: "نسبة الإكمال",
                      render: (r) =>
                        `${formatArNumber(r.completionRatePct)}٪`,
                    },
                  ]}
                  rows={learning.courses}
                />
                {!learning.courses.length ? (
                  <AdminEmpty text="لا تسجيلات في هذه الفترة." />
                ) : null}
              </Card>
            </>
          )}
      </section>
    </Container>
  );
}
