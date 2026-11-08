import { useMemo } from "react";
import { Activity, Ban, CalendarDays, CalendarRange, Hourglass, TrendingUp, Users, Wallet } from "lucide-react";
import { Area, AreaChart, CartesianGrid, Pie, PieChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "../../components/Button/Button";
import { Card } from "../../components/Card/Card";
import { Container } from "../../components/Container/Container";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { StatCard } from "../../components/StatCard/StatCard";
import { Table } from "../../components/Table/Table";
import { datedFileName, downloadCsv } from "../../lib/csv";
import { formatArCurrencyText, formatArNumber } from "../../lib/formatAr";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import { AdminEmpty, EMPTY_PAYMENT_SUMMARY, bucketLabel } from "./shared";
import type { AdminPaymentSummary, RevenuePoint, TopCourseRow } from "./shared";

type AdminUserSummary = {
  totalUsers: number;
  activeUsers: number;
  pendingUsers: number;
  suspendedUsers: number;
  byRole: {
    students: number;
    mentors: number;
    ambassadors: number;
    admins: number;
    finance?: number;
  };
};

const PIE_COLORS = ["#5234B7", "#9E59CD", "#C4B5FD", "#7C5CE0", "#E0D4FB"];

const EMPTY_USER_SUMMARY: AdminUserSummary = {
  totalUsers: 0,
  activeUsers: 0,
  pendingUsers: 0,
  suspendedUsers: 0,
  byRole: { students: 0, mentors: 0, ambassadors: 0, admins: 0, finance: 0 },
};

/** أرقام المحاور بالخطّ نفسه الذي تُكتب به البطاقات فوقها. */
const axisNumber = (value: number) => formatArNumber(Number(value));

export function AdminHome() {
  const query = useMemo(() => {
    const to = new Date();
    const from = new Date(to.getTime() - 30 * 86_400_000);
    return `from=${from.toISOString()}&to=${to.toISOString()}&granularity=day`;
  }, []);
  const paymentSummary = useBackendResource({
    path: "/payments/admin/summary",
    initial: EMPTY_PAYMENT_SUMMARY,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل الملخص المالي",
  });
  const userSummary = useBackendResource({
    path: "/users/admin/summary",
    initial: EMPTY_USER_SUMMARY,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل ملخص المستخدمين",
  });
  const series = useBackendResource<RevenuePoint[]>({
    path: `/reports/admin/revenue?${query}`,
    initial: [],
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل اتجاه الإيرادات",
  });
  const topCourses = useBackendResource<TopCourseRow[]>({
    path: `/reports/admin/top-courses?${query}&limit=5`,
    initial: [],
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل أداء المعسكرات",
  });

  return (
    <Container>
      <PageHeader title="لوحة تحكم إترا" />
      <DashboardResourceState
        state={paymentSummary}
        emptyTitle="لا توجد بيانات مالية"
        onRetry={paymentSummary.retry}
      >
        {(payments) => (
          <DashboardResourceState
            state={userSummary}
            emptyTitle="لا توجد بيانات مستخدمين"
            onRetry={userSummary.retry}
          >
            {(usersData) => (
              <DashboardResourceState
                state={series}
                emptyTitle="لا توجد بيانات إيراد"
                onRetry={series.retry}
              >
                {(seriesData) => (
                  <DashboardResourceState
                    state={topCourses}
                    emptyTitle="لا توجد مبيعات معسكرات"
                    onRetry={topCourses.retry}
                  >
                    {(courseData) => (
                      <AdminHomeContent
                        paymentSummary={payments}
                        userSummary={usersData}
                        series={seriesData}
                        topCourses={courseData}
                      />
                    )}
                  </DashboardResourceState>
                )}
              </DashboardResourceState>
            )}
          </DashboardResourceState>
        )}
      </DashboardResourceState>
    </Container>
  );
}

function AdminHomeContent({
  paymentSummary,
  userSummary,
  series,
  topCourses,
}: {
  paymentSummary: AdminPaymentSummary;
  userSummary: AdminUserSummary;
  series: RevenuePoint[];
  topCourses: TopCourseRow[];
}) {
  const rolePie = [
    { name: "طلاب", value: userSummary.byRole.students },
    { name: "مرشدون", value: userSummary.byRole.mentors },
    { name: "سفراء", value: userSummary.byRole.ambassadors },
    { name: "إدارة", value: userSummary.byRole.admins },
    { name: "المالية", value: userSummary.byRole.finance ?? 0 },
  ].filter((item) => item.value > 0);
  // الخادم القديم لا يرسل التقسيم؛ نشتقّه حتى لا يُعرض رقم «معلّقة» بلا تفسير.
  const pendingInProgress = paymentSummary.pendingInProgressCount ?? 0;
  const pendingAbandoned =
    paymentSummary.pendingAbandonedCount ??
    Math.max(0, paymentSummary.pendingCount - pendingInProgress);
  const chartData = series.map((point) => ({
    m: bucketLabel(point.bucket, "day"),
    v: point.revenue,
  }));

  function exportSummary() {
    downloadCsv(
      datedFileName("etra-admin-summary"),
      ["المؤشر", "القيمة"],
      [
        ["إيرادات اليوم (بتوقيت الرياض)", paymentSummary.todayRevenue],
        ["إيرادات هذا الشهر", paymentSummary.monthRevenue],
        ["إيرادات هذه السنة", paymentSummary.yearRevenue],
        ["عمليات مدفوعة هذه السنة", paymentSummary.yearPaidCount],
        ["عمليات مدفوعة منذ البداية", paymentSummary.paidCount],
        ["دفعات معلّقة منذ البداية", paymentSummary.pendingCount],
        ["إجمالي المستخدمين", userSummary.totalUsers],
      ],
    );
  }

  return (
    <>
      <section className="admin-work-queue" aria-label="متابعة العمل">
        <strong>متابعة العمل</strong>
        <Button to="/admin/transactions" variant="secondary">المعاملات · {formatArNumber(paymentSummary.pendingCount)} معلّقة منذ البداية</Button>
        <Button to="/admin/users" variant="ghost">المستخدمون · {formatArNumber(userSummary.pendingUsers)} بانتظار التفعيل</Button>
        <Button to="/admin/bootcamps" variant="ghost">إدارة المعسكرات</Button>
      </section>
      <div
        style={{
          display: "flex",
          justifyContent: "flex-end",
          marginBottom: 12,
        }}
      >
        <Button variant="secondary" onClick={exportSummary}>
          تصدير الملخص
        </Button>
      </div>
      <div
        className="dash-grid-4"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, 1fr)",
          gap: 16,
        }}
      >
        <StatCard
          icon={<Wallet size={18} strokeWidth={1.8} aria-hidden />}
          label="إيرادات اليوم"
          value={<SaudiRiyalAmount amount={paymentSummary.todayRevenue} />}
        />
        <StatCard
          icon={<CalendarDays size={18} strokeWidth={1.8} aria-hidden />}
          label="إيرادات هذا الشهر"
          value={<SaudiRiyalAmount amount={paymentSummary.monthRevenue} />}
        />
        <StatCard
          icon={<CalendarRange size={18} strokeWidth={1.8} aria-hidden />}
          label="إيرادات هذه السنة"
          value={<SaudiRiyalAmount amount={paymentSummary.yearRevenue} />}
        />
        {/* العدد بنطاق الإيراد المجاور له: كان «عمليات مدفوعة» عدّاً منذ البداية
            بجوار إيراد السنة، فلا يُقرأ الرقمان معاً. */}
        <StatCard
          icon={<TrendingUp size={18} strokeWidth={1.8} aria-hidden />}
          label="عمليات مدفوعة هذه السنة"
          value={formatArNumber(paymentSummary.yearPaidCount)}
        />
      </div>
      <div
        className="dash-grid-4"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, 1fr)",
          gap: 16,
          marginTop: 16,
        }}
      >
        <StatCard
          icon={<Users size={18} strokeWidth={1.8} aria-hidden />}
          label="إجمالي المستخدمين"
          value={formatArNumber(userSummary.totalUsers)}
        />
        <StatCard
          icon={<Hourglass size={18} strokeWidth={1.8} aria-hidden />}
          label="بانتظار التفعيل"
          value={formatArNumber(userSummary.pendingUsers)}
        />
        <StatCard
          icon={<Activity size={18} strokeWidth={1.8} aria-hidden />}
          label="النشطون"
          value={formatArNumber(userSummary.activeUsers)}
        />
        <StatCard
          icon={<Ban size={18} strokeWidth={1.8} aria-hidden />}
          label="الموقوفون"
          value={formatArNumber(userSummary.suspendedUsers)}
        />
      </div>
      <div
        className="dash-two-col"
        style={{
          display: "grid",
          gridTemplateColumns: "1.2fr 1fr",
          gap: 24,
          marginTop: 24,
        }}
      >
        <Card style={{ minHeight: 300 }}>
          <h2 className="etra-h4">اتجاه الإيرادات خلال ٣٠ يوماً</h2>
          {chartData.some((point) => point.v > 0) ? (
            // ‏SVG داخل سياق RTL يقلب ارتساء نصوص المحور فتركب أرقامُه خطَّه.
            <div style={{ height: 240 }} dir="ltr">
              <ResponsiveContainer>
                <AreaChart data={chartData}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border-default)"
                  />
                  <XAxis dataKey="m" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={axisNumber} width={48} />
                  <Tooltip
                    contentStyle={{ direction: "rtl" }}
                    formatter={(value) => formatArCurrencyText(Number(value ?? 0))}
                  />
                  <Area
                    type="monotone"
                    dataKey="v"
                    stroke="#5234B7"
                    fill="#C4B5FD"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <AdminEmpty text="لا توجد إيرادات مدفوعة خلال آخر ٣٠ يوماً." />
          )}
        </Card>
        <Card style={{ minHeight: 300 }}>
          <h2 className="etra-h4">توزيع المستخدمين</h2>
          {rolePie.length ? (
            <div style={{ height: 240 }}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie
                    data={rolePie}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={90}
                  >
                    {rolePie.map((item, index) => (
                      <Cell
                        key={item.name}
                        fill={
                          PIE_COLORS[index % PIE_COLORS.length] ?? "#5234B7"
                        }
                      />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <AdminEmpty text="لا يوجد مستخدمون مسجّلون." />
          )}
        </Card>
      </div>
      <div
        className="dash-two-col"
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 24,
          marginTop: 24,
        }}
      >
        <Card>
          <h2 className="etra-h4">أفضل ٥ معسكرات بالمبيعات</h2>
          <Table
            rowKey={(row) => row.courseId ?? row.title}
            columns={[
              { key: "title", header: "المعسكر", render: (row) => row.title },
              {
                key: "sales",
                header: "المبيعات",
                render: (row) => formatArNumber(row.sales),
              },
              {
                key: "revenue",
                header: "الإيراد",
                render: (row) => <SaudiRiyalAmount amount={row.revenue} />,
              },
            ]}
            rows={topCourses}
          />
          {!topCourses.length ? (
            <AdminEmpty text="لا توجد مبيعات معسكرات خلال آخر ٣٠ يوماً." />
          ) : null}
        </Card>
        <Card>
          <h2 className="etra-h4">إجراءات معلقة</h2>
          <p className="etra-small">
            {formatArNumber(userSummary.pendingUsers)} مستخدمين بانتظار التفعيل
          </p>
          <p className="etra-small">
            {formatArNumber(pendingAbandoned)} دفعة لم تكتمل
            · {formatArNumber(pendingInProgress)} قيد الدفع الآن
            (منذ البداية — صفحة التقارير تعدّ ما بدأ في الفترة المختارة فقط)
          </p>
          <Button to="/admin/users" variant="ghost" style={{ marginTop: 12 }}>
            عرض المستخدمين
          </Button>
          <Button to="/admin/transactions" variant="ghost" style={{ marginTop: 12 }}>عرض المعاملات</Button>
        </Card>
      </div>
    </>
  );
}
