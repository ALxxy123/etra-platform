import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Activity,
  BadgePercent,
  Ban,
  CalendarDays,
  CalendarRange,
  ChartColumn,
  CheckCircle2,
  Hourglass,
  Landmark,
  ReceiptText,
  TrendingUp,
  Undo2,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Pie,
  PieChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import {
  InputField,
  SelectField,
  TextAreaField,
} from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { ImageUploader } from "../components/ImageUploader/ImageUploader";
import { ProductImageUploader } from "../components/ProductImageUploader/ProductImageUploader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { StatCard } from "../components/StatCard/StatCard";
import { Table } from "../components/Table/Table";
import { RefundDialog } from "./adminRefundDialog";
import {
  backendDelete,
  backendErrorMessage,
  backendPatch,
  backendPost,
} from "../lib/backendClient";
import type { ResourceState } from "../lib/backendResource";
import type { CourseCategory } from "./adminCategories";
import {
  EMPTY_COURSE_FORM,
  courseToForm,
  coursePayload,
  validateCourseForm,
  type AdminCourseRow,
  type CourseFormValues,
} from "../lib/courseForm";
import { datedFileName, downloadCsv } from "../lib/csv";
import { formatArCurrencyText, formatArNumber } from "../lib/formatAr";
import { formatBootcampDateTime } from "../lib/bootcamps";
import { useBackendResource } from "../lib/useBackendResource";
import "./admin-tables.css";

type AdminPaymentSummary = {
  todayRevenue: number;
  monthRevenue: number;
  yearRevenue: number;
  totalRevenue: number;
  paidCount: number;
  todayPaidCount: number;
  monthPaidCount: number;
  yearPaidCount: number;
  pendingCount: number;
  failedCount: number;
};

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
  };
};

type AdminPayment = {
  id: string;
  amount: number;
  status: string;
  type: string;
  createdAt: string;
  user?: { fullName?: string | null; email?: string | null } | null;
  course?: { title?: string | null } | null;
  subscription?: { plan?: string | null } | null;
};

type AdminUser = {
  id: string;
  fullName: string;
  email: string;
  role: string;
  status: string;
  phone?: string | null;
  bio?: string | null;
  lastLoginAt?: string | null;
  createdAt?: string | null;
  /** إعفاء هذا الحساب من رمز الدخول — طابع زمني أو عدم */
  loginOtpExemptAt?: string | null;
};

type AdminPaginated<T> = {
  items: T[];
  total: number;
};

type AdminCourse = AdminCourseRow;

const PIE_COLORS = ["#5234B7", "#9E59CD", "#C4B5FD"];
const EMPTY_PAYMENT_SUMMARY: AdminPaymentSummary = {
  todayRevenue: 0,
  monthRevenue: 0,
  yearRevenue: 0,
  totalRevenue: 0,
  paidCount: 0,
  todayPaidCount: 0,
  monthPaidCount: 0,
  yearPaidCount: 0,
  pendingCount: 0,
  failedCount: 0,
};
const EMPTY_USER_SUMMARY: AdminUserSummary = {
  totalUsers: 0,
  activeUsers: 0,
  pendingUsers: 0,
  suspendedUsers: 0,
  byRole: { students: 0, mentors: 0, ambassadors: 0, admins: 0 },
};
const EMPTY_PAYMENTS: AdminPayment[] = [];
const EMPTY_USERS: AdminPaginated<AdminUser> = { items: [], total: 0 };
const EMPTY_ADMIN_USER_DETAIL: AdminUser = {
  id: "",
  fullName: "",
  email: "",
  role: "",
  status: "",
};
const EMPTY_COURSES: AdminPaginated<AdminCourse> = { items: [], total: 0 };

function roleLabel(role: string) {
  if (role === "FINANCE") return "المالية";
  if (role === "ADMIN") return "إدارة";
  if (role === "MENTOR") return "مرشد";
  if (role === "AMBASSADOR") return "سفير";
  return "طالب";
}

function statusLabel(status: string) {
  if (status === "PAID") return "مدفوع";
  if (status === "ACTIVE") return "نشط";
  if (status === "PENDING") return "معلق";
  if (status === "FAILED") return "فشل";
  if (status === "SUSPENDED") return "موقوف";
  return status;
}

function AdminEmpty({ text }: { text: string }) {
  return (
    <p className="etra-small" style={{ margin: 0, fontWeight: 700 }}>
      {text}
    </p>
  );
}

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
  ].filter((item) => item.value > 0);
  const chartData = series.map((point) => ({
    m: bucketLabel(point.bucket, "day"),
    v: point.revenue,
  }));

  function exportSummary() {
    downloadCsv(
      datedFileName("etra-admin-summary"),
      ["المؤشر", "القيمة"],
      [
        ["إيرادات اليوم", paymentSummary.todayRevenue],
        ["إيرادات الشهر", paymentSummary.monthRevenue],
        ["إيرادات السنة", paymentSummary.yearRevenue],
        ["العمليات المدفوعة", paymentSummary.paidCount],
        ["إجمالي المستخدمين", userSummary.totalUsers],
      ],
    );
  }

  return (
    <>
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
          label="إيرادات الشهر"
          value={<SaudiRiyalAmount amount={paymentSummary.monthRevenue} />}
        />
        <StatCard
          icon={<CalendarRange size={18} strokeWidth={1.8} aria-hidden />}
          label="إيرادات السنة"
          value={<SaudiRiyalAmount amount={paymentSummary.yearRevenue} />}
        />
        <StatCard
          icon={<TrendingUp size={18} strokeWidth={1.8} aria-hidden />}
          label="عمليات مدفوعة"
          value={formatArNumber(paymentSummary.paidCount)}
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
            <div style={{ height: 240 }}>
              <ResponsiveContainer>
                <AreaChart data={chartData}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border-default)"
                  />
                  <XAxis dataKey="m" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip
                    formatter={(value: number) => formatArCurrencyText(value)}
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
            · {formatArNumber(paymentSummary.pendingCount)} مدفوعات معلقة
          </p>
          <Button to="/admin/users" variant="ghost" style={{ marginTop: 12 }}>
            عرض المستخدمين
          </Button>
        </Card>
      </div>
    </>
  );
}

type MentorRevenueRow = {
  mentorId: string | null;
  name: string;
  email: string | null;
  courses: number;
  sales: number;
  revenue: number;
  mentorShare: number;
  platformShare: number;
};

type MentorRevenueReport = {
  mentorSharePct: number;
  items: MentorRevenueRow[];
  totalRevenue: number;
  totalMentorShare: number;
};

const EMPTY_MENTOR_REVENUE: MentorRevenueReport = {
  mentorSharePct: 0,
  items: [],
  totalRevenue: 0,
  totalMentorShare: 0,
};

export function AdminFinance() {
  const [days, setDays] = useState(365);
  const paymentSummaryResource = useBackendResource({
    path: "/payments/admin/summary",
    initial: EMPTY_PAYMENT_SUMMARY,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل الملخص المالي",
  });

  const query = useMemo(() => {
    const to = new Date();
    const from = new Date(to.getTime() - days * 86_400_000);
    return `from=${from.toISOString()}&to=${to.toISOString()}`;
  }, [days]);

  const reportResource = useBackendResource({
    path: `/reports/admin/mentors?${query}`,
    initial: EMPTY_MENTOR_REVENUE,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل تقرير إيرادات المرشدين",
  });
  const report = reportResource.data;
  const paymentSummary = paymentSummaryResource.data;

  function exportCsv() {
    downloadCsv(
      datedFileName("etra-mentor-revenue"),
      [
        "المرشد",
        "البريد",
        "المعسكرات",
        "المبيعات",
        "الإيراد",
        "حصة المرشد",
        "حصة المنصة",
      ],
      report.items.map((row) => [
        row.name,
        row.email ?? "",
        row.courses,
        row.sales,
        row.revenue,
        row.mentorShare,
        row.platformShare,
      ]),
    );
  }

  if (paymentSummaryResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="نظرة مالية" />
        <DashboardResourceState
          state={paymentSummaryResource}
          emptyTitle="لا توجد بيانات مالية"
          onRetry={paymentSummaryResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }
  if (reportResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="نظرة مالية" />
        <DashboardResourceState
          state={reportResource}
          emptyTitle="لا توجد بيانات مالية"
          onRetry={reportResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container>
      <PageHeader
        title="نظرة مالية"
        actions={
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {[30, 90, 365].map((option) => (
              <Button
                key={option}
                size="sm"
                variant={option === days ? "primary" : "ghost"}
                onClick={() => setDays(option)}
              >
                {option === 365
                  ? "آخر سنة"
                  : `آخر ${formatArNumber(option)} يوماً`}
              </Button>
            ))}
            <Button
              size="sm"
              variant="secondary"
              disabled={!report.items.length}
              onClick={exportCsv}
            >
              تصدير الصفحة CSV
            </Button>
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
          label="إيراد الفترة"
          value={<SaudiRiyalAmount amount={report.totalRevenue} />}
        />
        <StatCard
          icon={<Users size={18} strokeWidth={1.8} aria-hidden />}
          label="حصص المرشدين المثبتة وقت الشراء"
          value={<SaudiRiyalAmount amount={report.totalMentorShare} />}
        />
        <StatCard
          icon={<Landmark size={18} strokeWidth={1.8} aria-hidden />}
          label="حصة المنصة"
          value={
            <SaudiRiyalAmount
              amount={report.totalRevenue - report.totalMentorShare}
            />
          }
        />
        <StatCard
          icon={<TrendingUp size={18} strokeWidth={1.8} aria-hidden />}
          label="إجمالي الإيراد التاريخي"
          value={<SaudiRiyalAmount amount={paymentSummary.totalRevenue} />}
        />
      </div>

      <p className="etra-small" style={{ marginTop: 16 }}>
        النسبة الحالية {formatArNumber(report.mentorSharePct)}٪، وتُثبّت لكل
        عملية شراء عند إنشائها؛ تغيير الإعداد لاحقاً لا يعيد كتابة الأرباح
        التاريخية.
      </p>

      <div style={{ marginTop: 16 }}>
        <Table
          rowKey={(r) => r.mentorId ?? "platform"}
          columns={[
            { key: "n", header: "المرشد", render: (r) => r.name },
            {
              key: "c",
              header: "معسكرات مُباعة",
              render: (r) => formatArNumber(r.courses),
            },
            {
              key: "s",
              header: "عدد المبيعات",
              render: (r) => formatArNumber(r.sales),
            },
            {
              key: "t",
              header: "إجمالي الإيراد",
              render: (r) => <SaudiRiyalAmount amount={r.revenue} />,
            },
            {
              key: "m",
              header: "حصة المرشد",
              render: (r) => <SaudiRiyalAmount amount={r.mentorShare} />,
            },
            {
              key: "p",
              header: "حصة المنصة",
              render: (r) => <SaudiRiyalAmount amount={r.platformShare} />,
            },
          ]}
          rows={report.items}
        />
        {!report.items.length ? (
          <AdminEmpty text="لا مبيعات معسكرات في هذه الفترة." />
        ) : null}
      </div>
    </Container>
  );
}

export function AdminTransactions() {
  const [page, setPage] = useState(1);
  const paymentsResource = useBackendResource({
    path: `/payments/admin/page?page=${page}&pageSize=50`,
    initial: EMPTY_PAYMENT_PAGE,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل المعاملات",
  });
  const payments = paymentsResource.data.items;
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refundTarget, setRefundTarget] = useState<string | null>(null);

  /**
   * استرداد بطلب من الإدارة. سياسة الاسترداد معلنة في «الشروط» ولم يكن لها
   * زرّ ينفّذها — كان لا بدّ من الدخول للوحة البوابة يدوياً.
   *
   * التأكيد صار نافذة تعرض ما استهلكه الطالب بدل `window.confirm`: القرار
   * يُتّخذ على قدر ما شاهده، وسطرٌ واحد لا يحمل ذلك.
   */
  async function refund(
    paymentId: string,
    input: { reason: string; note?: string; override: boolean; reverseReference?: string },
  ) {
    setBusyId(paymentId);
    setError(null);
    try {
      await backendPost(`/payments/admin/${paymentId}/refund`, input);
      setRefundTarget(null);
      paymentsResource.retry();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر تنفيذ الاسترداد."));
    } finally {
      setBusyId(null);
    }
  }

  const rows = payments.map((payment) => ({
    /*
     * المعرّف الكامل مفتاحاً والمختصر للعرض: `slice(0, 8)` كان **يُستعمل
     * مفتاحاً لـReact** فمعرّفان يتشاركان بادئتهما يتصادمان.
     */
    id: payment.id,
    shortId: payment.id.slice(0, 8),
    at: payment.createdAt,
    st: payment.user?.fullName ?? payment.user?.email ?? "مستخدم",
    p:
      payment.course?.title ??
      (payment.subscription?.plan === "YEARLY"
        ? "اشتراك سنوي قديم"
        : payment.type === "SUBSCRIPTION"
          ? "اشتراك شهري قديم"
          : // «منتج» كانت تُطبع لكل دفعة بلا دورة، فيبدو العمود فارغ المعنى.
            // نوع الدفعة معلومة حقيقية أفضل من كلمة عامّة.
            `دفعة ${payment.type ?? "غير مصنّفة"}`),
    amount: Number(payment.amount ?? 0),
    s: statusLabel(payment.status),
    payment,
  }));

  function exportCsv() {
    downloadCsv(
      datedFileName(`etra-transactions-page-${page}`),
      ["المعرّف", "العميل", "البريد", "المنتج", "المبلغ", "الحالة", "التاريخ"],
      payments.map((payment) => [
        payment.id,
        payment.user?.fullName ?? "",
        payment.user?.email ?? "",
        payment.course?.title ??
          (payment.type === "SUBSCRIPTION" ? "اشتراك قديم" : "منتج"),
        Number(payment.amount ?? 0),
        statusLabel(payment.status),
        payment.createdAt,
      ]),
    );
  }

  if (paymentsResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="المعاملات" />
        <DashboardResourceState
          state={paymentsResource}
          emptyTitle="لا توجد معاملات"
          onRetry={paymentsResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container>
      <PageHeader
        title="المعاملات"
        actions={
          <Button
            variant="secondary"
            disabled={!payments.length}
            onClick={exportCsv}
          >
            تصدير الصفحة CSV
          </Button>
        }
      />
      <Table
        rowKey={(r) => r.id}
        columns={[
          {
            key: "id",
            header: "#",
            render: (r) => (
              <code title={r.id} className="admin-muted">
                {r.shortId}
              </code>
            ),
          },
          /*
           * عمود التاريخ كان غائباً عن الجدول وحده — موجوداً في البيانات وفي
           * تصدير الصفحة CSV. فبدت المعاملات المتشابهة (نفس المعسكر، نفس المبلغ،
           * نفس الحالة) صفوفاً مكرّرة لا يميّزها المشرف. وهو ما أربك الفحص.
           */
          {
            key: "at",
            header: "التاريخ",
            render: (r) => formatBootcampDateTime(r.at) || "—",
          },
          { key: "st", header: "الطالب", render: (r) => r.st },
          { key: "p", header: "المنتج", render: (r) => r.p },
          {
            key: "a",
            header: "المبلغ",
            render: (r) => <SaudiRiyalAmount amount={r.amount} />,
          },
          {
            key: "s",
            header: "الحالة",
            render: (r) => (
              <Badge
                tone={
                  r.s === "مدفوع" || r.s === "نشط"
                    ? "success"
                    : r.s === "فشل"
                      ? "error"
                      : "warning"
                }
              >
                {r.s}
              </Badge>
            ),
          },
          {
            key: "act",
            header: "إجراء",
            // الاسترداد للمدفوعة وحدها: البوابة ترفض غيرها، فإظهار الزرّ
            // عليها يَعِد بما لا يمكن تنفيذه.
            render: (r) =>
              r.payment.status === "PAID" ? (
                <Button
                  variant="secondary"
                  disabled={busyId !== null}
                  onClick={() => {
                    setError(null);
                    setRefundTarget(r.payment.id);
                  }}
                >
                  {busyId === r.payment.id ? "جارٍ…" : "استرداد"}
                </Button>
              ) : (
                <span className="admin-muted">—</span>
              ),
          },
        ]}
        rows={rows}
      />
      {/*
       * خطأ الاسترداد يُعرض داخل النافذة ما دامت مفتوحة — عرضه خلفها في الصفحة
       * يعني رسالة لا يراها من تسبّب فيها.
       */}
      {error && !refundTarget ? (
        <p className="admin-error-line" role="alert">
          {error}
        </p>
      ) : null}
      {refundTarget ? (
        <RefundDialog
          paymentId={refundTarget}
          submitting={busyId !== null}
          error={error}
          onClose={() => {
            setRefundTarget(null);
            setError(null);
          }}
          onConfirm={(input) => void refund(refundTarget, input)}
        />
      ) : null}
      <nav aria-label="صفحات المعاملات" className="admin-toolbar">
        <Button
          variant="secondary"
          disabled={page <= 1}
          onClick={() => setPage((value) => value - 1)}
        >
          السابق
        </Button>
        <span role="status">
          الصفحة {formatArNumber(page)} من{" "}
          {formatArNumber(Math.max(1, paymentsResource.data.totalPages))} —{" "}
          {formatArNumber(paymentsResource.data.total)} معاملة
        </span>
        <Button
          variant="secondary"
          disabled={page >= paymentsResource.data.totalPages}
          onClick={() => setPage((value) => value + 1)}
        >
          التالي
        </Button>
      </nav>
      <p className="admin-muted">
        التصدير يشمل الصفحة الحالية. استخدم التنقّل للوصول إلى بقية السجل.
      </p>
      {!rows.length ? <AdminEmpty text="لا توجد معاملات مسجّلة بعد." /> : null}
    </Container>
  );
}

const EMPTY_PAYMENT_PAGE = {
  items: EMPTY_PAYMENTS,
  page: 1,
  pageSize: 50,
  total: 0,
  totalPages: 0,
};

type AdminPayout = {
  id: string;
  amount: number | string;
  currency: string;
  status: string;
  reference?: string | null;
  paidAt?: string | null;
  createdAt: string;
  ambassador?: {
    user?: { fullName?: string | null; email?: string | null } | null;
  } | null;
};

const EMPTY_PAYOUTS: AdminPayout[] = [];

const PAYOUT_STATUS_LABELS: Record<string, string> = {
  PENDING: "بانتظار الموافقة",
  PROCESSING: "قيد التحويل",
  PAID: "مدفوع",
  FAILED: "مرفوض/فشل",
};

function payoutTone(status: string): "success" | "warning" | "error" | "info" {
  if (status === "PAID") return "success";
  if (status === "PROCESSING") return "info";
  if (status === "FAILED") return "error";
  return "warning";
}

export function AdminPayouts() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const payoutsResource = useBackendResource({
    path: "/ambassadors/admin/payouts",
    initial: EMPTY_PAYOUTS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل مدفوعات السفراء",
  });
  const payouts = payoutsResource.data;

  async function act(id: string, action: "approve" | "paid" | "reject") {
    setBusyId(id);
    setError(null);
    try {
      await backendPatch(
        `/ambassadors/admin/payouts/${id}/${action}`,
        undefined,
      );
      payoutsResource.retry();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر تحديث حالة الطلب."));
    } finally {
      setBusyId(null);
    }
  }

  function exportCsv() {
    downloadCsv(
      datedFileName("etra-payouts"),
      [
        "السفير",
        "البريد",
        "المبلغ",
        "العملة",
        "الحالة",
        "المرجع",
        "تاريخ الإنشاء",
        "تاريخ الصرف",
      ],
      payouts.map((p) => [
        p.ambassador?.user?.fullName ?? "",
        p.ambassador?.user?.email ?? "",
        Number(p.amount),
        p.currency,
        PAYOUT_STATUS_LABELS[p.status] ?? p.status,
        p.reference ?? "",
        p.createdAt,
        p.paidAt ?? "",
      ]),
    );
  }

  if (payoutsResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="مدفوعات السفراء" />
        <DashboardResourceState
          state={payoutsResource}
          emptyTitle="لا توجد مدفوعات"
          onRetry={payoutsResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container>
      <PageHeader
        title="مدفوعات السفراء"
        actions={
          <Button
            variant="secondary"
            disabled={!payouts.length}
            onClick={exportCsv}
          >
            تصدير الصفحة CSV
          </Button>
        }
      />
      {error ? <AdminEmpty text={error} /> : null}
      <Table
        rowKey={(r) => r.id}
        columns={[
          {
            key: "n",
            header: "السفير",
            render: (r) =>
              r.ambassador?.user?.fullName ??
              r.ambassador?.user?.email ??
              "سفير",
          },
          {
            key: "a",
            header: "المبلغ",
            render: (r) => <SaudiRiyalAmount amount={Number(r.amount)} />,
          },
          {
            key: "s",
            header: "الحالة",
            render: (r) => (
              <Badge tone={payoutTone(r.status)}>
                {PAYOUT_STATUS_LABELS[r.status] ?? r.status}
              </Badge>
            ),
          },
          { key: "r", header: "المرجع", render: (r) => r.reference ?? "—" },
          {
            key: "x",
            header: "",
            render: (r) => (
              <div style={{ display: "flex", gap: 6 }}>
                {r.status === "PENDING" ? (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busyId === r.id}
                    onClick={() => act(r.id, "approve")}
                  >
                    موافقة
                  </Button>
                ) : null}
                {r.status === "PROCESSING" ? (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busyId === r.id}
                    onClick={() => act(r.id, "paid")}
                  >
                    تأكيد الصرف
                  </Button>
                ) : null}
                {r.status !== "PAID" && r.status !== "FAILED" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyId === r.id}
                    onClick={() => act(r.id, "reject")}
                  >
                    رفض
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]}
        rows={payouts}
      />
      {!payouts.length ? (
        <AdminEmpty text="لا توجد طلبات صرف مسجّلة بعد." />
      ) : null}
    </Container>
  );
}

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

type RevenuePoint = { bucket: string; revenue: number; orders: number };
type TopCourseRow = {
  courseId: string | null;
  title: string;
  revenue: number;
  sales: number;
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

function bucketLabel(iso: string, granularity: string): string {
  const date = new Date(iso);
  if (granularity === "month") {
    return date.toLocaleDateString("ar-SA", {
      month: "short",
      year: "numeric",
    });
  }
  return date.toLocaleDateString("ar-SA", { day: "numeric", month: "short" });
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

const USER_ROLE_TABS: Array<{ label: string; role: string | null }> = [
  { label: "الكل", role: null },
  { label: "الطلاب", role: "STUDENT" },
  { label: "المرشدون", role: "MENTOR" },
  { label: "السفراء", role: "AMBASSADOR" },
  { label: "الإدارة", role: "ADMIN" },
  { label: "المالية", role: "FINANCE" },
];
const ROLE_OPTIONS = ["STUDENT", "MENTOR", "AMBASSADOR", "ADMIN", "FINANCE"] as const;

/**
 * مسار صفحة تفاصيل المستخدم حسب دوره، أو `null` لمن لا صفحة له.
 *
 * الشاشات الثلاث (`AdminStudentDetail` و`AdminMentorDetail`
 * و`AdminAmbassadorDetail`) كاملة وموصولة بـ`GET /users/:id`، لكن لا رابط
 * يقود إليها في المستودع كلّه — فلا يفتحها أدمن إلا بكتابة العنوان يدوياً.
 *
 * **ولا مسار للأدمن**: `AppRoutes` يعرّف الطالب والمرشد والسفير فقط، فصفّ
 * بدور `ADMIN` يبقى نصّاً لا رابطاً مكسوراً.
 */
function userDetailPath(role: string, id: string): string | null {
  if (role === "STUDENT") return `/admin/users/students/${id}`;
  if (role === "MENTOR") return `/admin/users/mentors/${id}`;
  if (role === "AMBASSADOR") return `/admin/users/ambassadors/${id}`;
  return null;
}

export function AdminUsers() {
  const [roleFilter, setRoleFilter] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const usersResource = useBackendResource({
    path: "/users?pageSize=100",
    initial: EMPTY_USERS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل المستخدمين",
  });
  const users = usersResource.data;

  const rows = useMemo(
    () =>
      users.items.filter((user) =>
        roleFilter ? user.role === roleFilter : true,
      ),
    [users.items, roleFilter],
  );

  async function run(id: string, action: () => Promise<unknown>) {
    setBusyId(id);
    setError(null);
    try {
      await action();
      usersResource.retry();
    } catch {
      setError(
        "تعذّر تنفيذ العملية. تأكد من صلاحيات الإدارة وأنك مسجّل الدخول.",
      );
    } finally {
      setBusyId(null);
    }
  }

  function changeRole(user: AdminUser, role: string) {
    if (role === user.role) return;
    void run(user.id, () => backendPatch(`/users/${user.id}/role`, { role }));
  }

  function toggleStatus(user: AdminUser) {
    const nextStatus = user.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    void run(user.id, () =>
      backendPatch(`/users/${user.id}/status`, { status: nextStatus }),
    );
  }

  /**
   * منح/سحب إعفاء الحساب من رمز الدخول. المنح يُخفّف بوّابة دخول فيُستأذن
   * عليه صراحةً — على نمط تأكيد الحذف أدناه. والسحب لا يُستأذن: العودة إلى
   * الوضع الأكثر تشدّداً لا تحتاج حارساً.
   */
  function toggleLoginOtpExempt(user: AdminUser) {
    const exempt = !user.loginOtpExemptAt;
    if (
      exempt &&
      !window.confirm(
        `إعفاء «${user.fullName}» من رمز الدخول؟ سيدخل بكلمة مروره وحدها، ` +
          `فمن يعرفها يدخل الحساب. التسجيل الأول يبقى بحاجة إلى رمز.`,
      )
    )
      return;

    void run(user.id, () =>
      backendPatch(`/users/${user.id}/login-otp-exempt`, { exempt }),
    );
  }

  function removeUser(user: AdminUser) {
    if (
      !window.confirm(
        `حذف المستخدم «${user.fullName}»؟ لا يمكن التراجع بسهولة.`,
      )
    )
      return;
    void run(user.id, () => backendDelete(`/users/${user.id}`));
  }

  if (usersResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="جميع المستخدمين" />
        <DashboardResourceState
          state={usersResource}
          emptyTitle="لا يوجد مستخدمون"
          onRetry={usersResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container>
      <PageHeader
        title="جميع المستخدمين"
        actions={
          <Badge tone="brand">{formatArNumber(users.total)} مستخدم</Badge>
        }
      />
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {USER_ROLE_TABS.map((tab) => (
          <button
            key={tab.label}
            type="button"
            onClick={() => setRoleFilter(tab.role)}
            style={{
              border: "none",
              background: "transparent",
              padding: 0,
              cursor: "pointer",
            }}
          >
            <Badge tone={roleFilter === tab.role ? "brand" : "gray"}>
              {tab.label}
            </Badge>
          </button>
        ))}
      </div>
      {error ? <AdminEmpty text={error} /> : null}
      <Table
        rowKey={(r) => r.id}
        columns={[
          {
            key: "n",
            header: "الاسم",
            render: (r) => {
              const to = userDetailPath(r.role, r.id);
              return to ? <Link to={to}>{r.fullName}</Link> : r.fullName;
            },
          },
          { key: "e", header: "البريد", render: (r) => r.email },
          {
            key: "r",
            header: "الدور",
            render: (r) => (
              <select
                value={r.role}
                disabled={busyId === r.id}
                onChange={(e) => changeRole(r, e.target.value)}
                aria-label={`دور ${r.fullName}`}
              >
                {ROLE_OPTIONS.map((role) => (
                  <option key={role} value={role}>
                    {roleLabel(role)}
                  </option>
                ))}
              </select>
            ),
          },
          {
            key: "s",
            header: "الحالة",
            render: (r) => (
              <Badge tone={r.status === "ACTIVE" ? "success" : "gray"}>
                {statusLabel(r.status)}
              </Badge>
            ),
          },
          {
            key: "otp",
            header: "رمز الدخول",
            // حسابات الإدارة معفاة بحكم دورها في الباكند، فزرٌّ هنا يوهم أنه
            // يغيّر شيئاً بينما الدور يسبقه دائماً.
            render: (r) =>
              r.role === "ADMIN" ? (
                <Badge tone="gray">معفى (إدارة)</Badge>
              ) : (
                <div
                  style={{ display: "flex", gap: 6, alignItems: "center" }}
                >
                  <Badge tone={r.loginOtpExemptAt ? "warning" : "success"}>
                    {r.loginOtpExemptAt ? "بلا رمز" : "مطلوب"}
                  </Badge>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyId === r.id}
                    onClick={() => toggleLoginOtpExempt(r)}
                  >
                    {r.loginOtpExemptAt ? "إعادة الرمز" : "إعفاء"}
                  </Button>
                </div>
              ),
          },
          {
            key: "a",
            header: "",
            render: (r) => (
              <div style={{ display: "flex", gap: 6 }}>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busyId === r.id}
                  onClick={() => toggleStatus(r)}
                >
                  {r.status === "ACTIVE" ? "تعليق" : "تفعيل"}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busyId === r.id}
                  onClick={() => removeUser(r)}
                >
                  حذف
                </Button>
              </div>
            ),
          },
        ]}
        rows={rows}
      />
      {!rows.length ? (
        <AdminEmpty text="لا يوجد مستخدمون بهذا التصنيف." />
      ) : null}
    </Container>
  );
}

export function AdminStudentDetail() {
  return <AdminUserDetail expectedRole="STUDENT" title="تفاصيل الطالب" />;
}

export function AdminMentorDetail() {
  return <AdminUserDetail expectedRole="MENTOR" title="تفاصيل المرشد" />;
}

export function AdminAmbassadorDetail() {
  return <AdminUserDetail expectedRole="AMBASSADOR" title="تفاصيل السفير" />;
}

function AdminUserDetail({
  expectedRole,
  title,
}: {
  expectedRole: string;
  title: string;
}) {
  const { id } = useParams();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const user = useBackendResource<AdminUser>({
    path: id ? `/users/${id}` : null,
    initial: EMPTY_ADMIN_USER_DETAIL,
    isEmpty: (value) => !value.id,
    errorMessage: "تعذّر تحميل بيانات المستخدم",
  });

  async function toggleStatus(data: AdminUser) {
    setBusy(true);
    setActionError("");
    try {
      await backendPatch(`/users/${data.id}/status`, {
        status: data.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE",
      });
      user.retry();
    } catch (error) {
      setActionError(backendErrorMessage(error, "تعذّر تحديث حالة المستخدم"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Container>
      <PageHeader title={title} />
      <DashboardResourceState
        state={user}
        emptyTitle="لم يتم تحديد مستخدم"
        notFoundTitle="المستخدم غير موجود"
        onRetry={user.retry}
      >
        {(data) => (
          <Card style={{ display: "grid", gap: 16 }}>
            {data.role !== expectedRole ? (
              <p role="alert" className="etra-small">
                هذا الحساب مسجّل بدور {roleLabel(data.role)} وليس الدور المتوقع
                لهذا الرابط.
              </p>
            ) : null}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                gap: 12,
              }}
            >
              <div>
                <span className="etra-small">الاسم</span>
                <strong>{data.fullName}</strong>
              </div>
              <div>
                <span className="etra-small">البريد</span>
                <strong dir="ltr">{data.email}</strong>
              </div>
              <div>
                <span className="etra-small">الدور</span>
                <strong>{roleLabel(data.role)}</strong>
              </div>
              <div>
                <span className="etra-small">الحالة</span>
                <Badge tone={data.status === "ACTIVE" ? "success" : "warning"}>
                  {statusLabel(data.status)}
                </Badge>
              </div>
              {data.phone ? (
                <div>
                  <span className="etra-small">الجوال</span>
                  <strong dir="ltr">{data.phone}</strong>
                </div>
              ) : null}
              {data.createdAt ? (
                <div>
                  <span className="etra-small">تاريخ الإنشاء</span>
                  <strong>
                    {new Intl.DateTimeFormat("ar-SA", {
                      dateStyle: "medium",
                    }).format(new Date(data.createdAt))}
                  </strong>
                </div>
              ) : null}
              {data.lastLoginAt ? (
                <div>
                  <span className="etra-small">آخر دخول</span>
                  <strong>
                    {new Intl.DateTimeFormat("ar-SA", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(data.lastLoginAt))}
                  </strong>
                </div>
              ) : null}
            </div>
            {data.bio ? <p className="etra-body">{data.bio}</p> : null}
            {actionError ? (
              <p role="alert" className="etra-small">
                {actionError}
              </p>
            ) : null}
            <div>
              <Button
                variant={data.status === "ACTIVE" ? "danger" : "primary"}
                disabled={busy}
                onClick={() => void toggleStatus(data)}
              >
                {busy
                  ? "جارٍ الحفظ…"
                  : data.status === "ACTIVE"
                    ? "تعليق الحساب"
                    : "تفعيل الحساب"}
              </Button>
            </div>
          </Card>
        )}
      </DashboardResourceState>
      {/*
        معسكرات هذا الشخص — الجواب على «ما المفتوح له؟» من ناحيته هو، لا من
        ناحية المعسكر. تُعرض للطلاب وحدهم: المرشد لا يشتري معسكراً.
      */}
      {expectedRole === "STUDENT" && id ? (
        <AdminStudentBootcamps studentId={id} />
      ) : null}
    </Container>
  );
}

type StudentBootcamp = {
  enrollmentId: string;
  course: { id: string; title: string; slug: string; startsAt: string | null };
  enrollmentStatus: string;
  hasAccess: boolean;
  enrolledAt: string | null;
  progressPercent: number;
  attended: number;
  totalSessions: number;
  attendanceRate: number;
  certificate: { id: string; status: string } | null;
  amountPaid: number | null;
};

const NO_STUDENT_BOOTCAMPS: StudentBootcamp[] = [];

/** معسكرات طالب بعينه — بطاقة داخل صفحته في لوحة الأدمن. */
function AdminStudentBootcamps({ studentId }: { studentId: string }) {
  const bootcamps = useBackendResource<StudentBootcamp[]>({
    path: `/courses/bootcamps/admin/student/${studentId}`,
    initial: NO_STUDENT_BOOTCAMPS,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: "تعذّر تحميل معسكرات الطالب.",
  });

  return (
    <Card className="admin-card" style={{ marginBlockStart: 20 }}>
      <h2 className="etra-h4">معسكراته</h2>
      <DashboardResourceState
        state={bootcamps}
        onRetry={bootcamps.retry}
        emptyTitle="لا معسكرات"
        emptyDescription="لم يشترك هذا الطالب في أي معسكر بعد."
      >
        {(rows) => (
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">المعسكر</th>
                  <th scope="col">الوصول</th>
                  <th scope="col">الحضور</th>
                  <th scope="col">التقدّم</th>
                  <th scope="col">المدفوع</th>
                  <th scope="col">الشهادة</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.enrollmentId}>
                    <th scope="row">
                      <Button
                        size="sm"
                        variant="ghost"
                        to={`/admin/bootcamps/${row.course.id}`}
                      >
                        {row.course.title}
                      </Button>
                    </th>
                    <td>
                      <Badge tone={row.hasAccess ? "success" : "error"}>
                        {row.hasAccess ? "مفتوح" : "مسحوب"}
                      </Badge>
                    </td>
                    <td>
                      {row.totalSessions === 0
                        ? "لا جلسات بعد"
                        : `${formatArNumber(row.attended)} من ${formatArNumber(row.totalSessions)} — ${formatArNumber(row.attendanceRate)}٪`}
                    </td>
                    <td>{formatArNumber(row.progressPercent)}٪</td>
                    <td>
                      {row.amountPaid === null ? (
                        "—"
                      ) : (
                        <SaudiRiyalAmount amount={row.amountPaid} />
                      )}
                    </td>
                    <td>
                      {row.certificate
                        ? row.certificate.status === "REVOKED"
                          ? "مسحوبة"
                          : "صادرة"
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DashboardResourceState>
    </Card>
  );
}

type AdminSetting = {
  key: string;
  label: string;
  group: string;
  isPublic: boolean;
  value: string | number;
  defaultValue: string | number;
};

const EMPTY_SETTINGS: AdminSetting[] = [];

const SETTING_GROUP_LABELS: Record<string, string> = {
  store: "المتجر",
  finance: "التوزيع المالي",
  invoice: "الفوترة",
};

export function AdminPlatformSettings() {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const settingsResource = useBackendResource({
    path: "/settings/admin",
    initial: EMPTY_SETTINGS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل إعدادات المنصة",
  });
  const settings = settingsResource.data;

  // المسودّة تحمل المعدَّل فقط، فالقيم القادمة من الخادم تبقى مرجعاً
  // وزر «حفظ» يرسل ما تغيّر لا الكتالوج كله.
  const groups = useMemo(() => {
    const byGroup = new Map<string, AdminSetting[]>();
    for (const setting of settings) {
      if (setting.group === "plans") continue;
      const list = byGroup.get(setting.group) ?? [];
      list.push(setting);
      byGroup.set(setting.group, list);
    }
    return [...byGroup.entries()];
  }, [settings]);

  const dirtyKeys = Object.keys(draft).filter((key) => {
    const setting = settings.find((s) => s.key === key);
    return setting !== undefined && draft[key] !== String(setting.value);
  });

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const patch: Record<string, string | number> = {};
      for (const key of dirtyKeys) {
        const setting = settings.find((s) => s.key === key);
        if (!setting) continue;
        const raw = draft[key] ?? "";
        patch[key] = typeof setting.value === "number" ? Number(raw) : raw;
      }
      await backendPatch("/settings/admin", patch);
      setDraft({});
      setSaved(true);
      settingsResource.retry();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر حفظ الإعدادات."));
    } finally {
      setBusy(false);
    }
  }

  if (settingsResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="إعدادات المنصة" />
        <DashboardResourceState
          state={settingsResource}
          emptyTitle="لا توجد إعدادات"
          onRetry={settingsResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container>
      <PageHeader
        title="إعدادات المنصة"
        actions={
          <Button
            variant="primary"
            onClick={save}
            disabled={busy || dirtyKeys.length === 0}
          >
            {busy
              ? "جارٍ الحفظ..."
              : `حفظ${dirtyKeys.length ? ` (${formatArNumber(dirtyKeys.length)})` : ""}`}
          </Button>
        }
      />

      {error ? <AdminEmpty text={error} /> : null}
      {saved && !dirtyKeys.length ? (
        <AdminEmpty text="حُفظت الإعدادات وسرت على المتجر فوراً." />
      ) : null}

      {groups.map(([group, items]) => (
        <Card key={group} style={{ marginBottom: 16 }}>
          <h2 className="etra-h4">{SETTING_GROUP_LABELS[group] ?? group}</h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 12,
              marginTop: 12,
            }}
          >
            {items.map((setting) => (
              <InputField
                key={setting.key}
                id={`setting-${setting.key}`}
                label={setting.label}
                type={typeof setting.value === "number" ? "number" : "text"}
                value={draft[setting.key] ?? String(setting.value)}
                onChange={(e) =>
                  setDraft({ ...draft, [setting.key]: e.target.value })
                }
                hint={setting.isPublic ? "يظهر للزوار" : "داخلي"}
              />
            ))}
          </div>
        </Card>
      ))}

      {!settings.length ? (
        <AdminEmpty text="تعذّر تحميل الإعدادات — تأكد من صلاحيات الإدارة." />
      ) : null}
    </Container>
  );
}

const COURSE_LEVELS = ["BEGINNER", "INTERMEDIATE", "ADVANCED"] as const;
function levelLabelAr(level: string) {
  if (level === "INTERMEDIATE") return "متوسط";
  if (level === "ADVANCED") return "متقدم";
  return "مبتدئ";
}

const COURSE_STATUSES: Array<[string, string]> = [
  ["DRAFT", "مسودة"],
  ["PUBLISHED", "منشورة"],
  ["ARCHIVED", "مؤرشفة"],
];

function courseStatusLabel(status: string): string {
  return COURSE_STATUSES.find(([value]) => value === status)?.[1] ?? "مسودة";
}

function courseStatusTone(status: string): "success" | "warning" | "gray" {
  if (status === "PUBLISHED") return "success";
  if (status === "ARCHIVED") return "gray";
  return "warning";
}

const NO_CATEGORIES: CourseCategory[] = [];

/**
 * إدارة الدورات. كانت تُنشئ وتنشر وتحذف فقط بستة حقول من أصل خمسة عشر —
 * فلا غلاف ولا وصف ولا مدة ولا تصنيف، وهي بالضبط الحقول التي تجعل الدورة
 * تبدو حقيقية في الكتالوج. الآن محرّر كامل بزرّ تعديل لكل صف.
 *
 * المعسكرات لا تظهر هنا: لها `/admin/bootcamps` بحقولها الخاصة.
 */
export function AdminTracks() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [form, setForm] = useState<CourseFormValues>(EMPTY_COURSE_FORM);

  const coursesResource = useBackendResource({
    path: "/courses/admin?pageSize=100",
    initial: EMPTY_COURSES,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل المعسكرات",
  });
  const categoriesResource = useBackendResource<CourseCategory[]>({
    path: "/categories",
    initial: NO_CATEGORIES,
    auth: false,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل التصنيفات",
  });
  const courses = coursesResource.data;
  const categories = categoriesResource.data;
  const reload = () => {
    coursesResource.retry();
    categoriesResource.retry();
  };

  // المعسكر `Course` بـ`kind = BOOTCAMP`، ولوحته منفصلة بحقول المواعيد
  // والمقاعد. خلطهما هنا يعني تعديل معسكر بنموذج لا يعرض تواريخه.
  const rows = useMemo(
    () =>
      courses.items.filter((course) => (course.kind ?? "COURSE") === "COURSE"),
    [courses.items],
  );

  function set(patch: Partial<CourseFormValues>) {
    setForm((current) => ({ ...current, ...patch }));
  }

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_COURSE_FORM);
    setShowForm(true);
    setError(null);
    setNotice(null);
  }

  function openEdit(course: AdminCourse) {
    setEditingId(course.id);
    setForm(courseToForm(course));
    setShowForm(true);
    setError(null);
    setNotice(null);
  }

  async function run(
    id: string,
    action: () => Promise<unknown>,
    fallback: string,
  ) {
    setBusyId(id);
    setError(null);
    try {
      await action();
      reload();
      return true;
    } catch (err) {
      setError(backendErrorMessage(err, fallback));
      return false;
    } finally {
      setBusyId(null);
    }
  }

  function togglePublish(course: AdminCourse) {
    const status = course.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED";
    void run(
      course.id,
      () => backendPatch(`/courses/${course.id}`, { status }),
      "تعذّر تغيير حالة النشر.",
    );
  }

  function removeCourse(course: AdminCourse) {
    if (!window.confirm(`حذف المعسكر «${course.title}»؟`)) return;
    void run(
      course.id,
      () => backendDelete(`/courses/${course.id}`),
      "تعذّر حذف المعسكر.",
    );
  }

  async function save() {
    const problem = validateCourseForm(form);
    if (problem) {
      setError(problem);
      return;
    }
    const body = coursePayload(form);
    const ok = await run(
      editingId ?? "new",
      () =>
        editingId
          ? backendPatch(`/courses/${editingId}`, body)
          : backendPost("/courses", body),
      "تعذّر حفظ المعسكر. قد يكون الـ slug مستخدماً مسبقاً.",
    );
    if (ok) {
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_COURSE_FORM);
      setNotice(editingId ? "حُفظت التعديلات." : "أُنشئ المعسكر.");
    }
  }

  if (coursesResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="إدارة المعسكرات" />
        <DashboardResourceState
          state={coursesResource}
          emptyTitle="لا توجد معسكرات"
          onRetry={coursesResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }
  if (categoriesResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="إدارة المعسكرات" />
        <DashboardResourceState
          state={categoriesResource}
          emptyTitle="لا توجد تصنيفات"
          onRetry={categoriesResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container>
      <PageHeader
        title="إدارة المعسكرات"
        subtitle="كل ما يُملأ هنا هو ما يراه الزائر في الكتالوج — والمعسكر لا يظهر للعامة حتى يُنشر."
        actions={
          <Button
            variant="primary"
            onClick={showForm ? () => setShowForm(false) : openCreate}
          >
            {showForm ? "إلغاء" : "إضافة معسكر +"}
          </Button>
        }
      />

      {error ? <AdminEmpty text={error} /> : null}
      {notice ? (
        <p
          className="etra-small"
          role="status"
          style={{ fontWeight: 700, marginBottom: 12 }}
        >
          {notice}
        </p>
      ) : null}

      {showForm ? (
        <Card style={{ marginBottom: 16, display: "grid", gap: 12 }}>
          <div
            style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}
          >
            <InputField
              id="course-title"
              label="عنوان المعسكر"
              value={form.title}
              onChange={(e) => set({ title: e.target.value })}
            />
            <InputField
              id="course-slug"
              label="slug (إنجليزي)"
              value={form.slug}
              placeholder="intro-python"
              onChange={(e) => set({ slug: e.target.value })}
            />
          </div>

          <InputField
            id="course-short"
            label="الوصف المختصر (يظهر على البطاقة)"
            value={form.shortDescription}
            onChange={(e) => set({ shortDescription: e.target.value })}
          />
          <TextAreaField
            id="course-desc"
            label="الوصف الكامل"
            value={form.description}
            onChange={(e) => set({ description: e.target.value })}
          />

          <ProductImageUploader
            label="صورة غلاف المعسكر"
            value={form.thumbnailUrl || null}
            disabled={busyId !== null}
            onBusyChange={setImageBusy}
            onChange={(url) => set({ thumbnailUrl: url ?? "" })}
          />

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr 1fr",
              gap: 12,
            }}
          >
            <InputField
              id="course-price"
              label="السعر"
              type="number"
              value={form.price}
              onChange={(e) => set({ price: e.target.value })}
            />
            <InputField
              id="course-compare"
              label="سعر الشطب (اختياري)"
              type="number"
              value={form.compareAtPrice}
              onChange={(e) => set({ compareAtPrice: e.target.value })}
            />
            <InputField
              id="course-duration"
              label="المدة (ساعات)"
              type="number"
              value={form.durationHours}
              placeholder="غير محدّدة"
              onChange={(e) => set({ durationHours: e.target.value })}
            />
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr 1fr",
              gap: 12,
            }}
          >
            <SelectField
              id="course-category"
              label="التصنيف"
              value={form.categoryId}
              onChange={(e) => set({ categoryId: e.target.value })}
            >
              <option value="">بلا تصنيف</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="course-level"
              label="المستوى"
              value={form.level}
              onChange={(e) => set({ level: e.target.value })}
            >
              {COURSE_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {levelLabelAr(level)}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="course-status"
              label="حالة النشر"
              value={form.status}
              onChange={(e) => set({ status: e.target.value })}
            >
              {COURSE_STATUSES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          </div>

          {!categories.length ? (
            <p className="etra-small">
              لا توجد تصنيفات بعد — أنشئها من «التصنيفات» ليظهر مجال المعسكر على
              بطاقتها.
            </p>
          ) : null}

          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={form.isFree}
              onChange={(e) => set({ isFree: e.target.checked })}
            />
            <span>معسكر مجاني</span>
          </label>

          <div>
            <Button
              variant="primary"
              onClick={save}
              disabled={busyId !== null || imageBusy}
            >
              {busyId !== null
                ? "جارٍ الحفظ..."
                : editingId
                  ? "حفظ التعديل"
                  : "إنشاء المعسكر"}
            </Button>
            {/* زرّ معطَّل بلا سبب معروض يُقرأ عطلاً. */}
            {imageBusy ? (
              <p
                role="status"
                style={{ alignSelf: "center", margin: 0, fontSize: 13 }}
              >
                أنهِ اعتماد صورة الغلاف أولاً.
              </p>
            ) : null}
          </div>
        </Card>
      ) : null}

      <Table
        rowKey={(r) => r.id}
        columns={[
          {
            key: "n",
            header: "المعسكر",
            render: (r) => (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {r.thumbnailUrl ? (
                  <img
                    src={r.thumbnailUrl}
                    alt=""
                    style={{
                      width: 44,
                      height: 30,
                      borderRadius: 4,
                      objectFit: "cover",
                    }}
                  />
                ) : null}
                <span>{r.title}</span>
              </div>
            ),
          },
          {
            key: "cat",
            header: "التصنيف",
            render: (r) =>
              categories.find((c) => c.id === r.categoryId)?.name ?? "—",
          },
          {
            key: "d",
            header: "المدة",
            render: (r) =>
              r.durationMinutes && r.durationMinutes > 0
                ? `${formatArNumber(Math.round(r.durationMinutes / 60))} ساعة`
                : "—",
          },
          {
            key: "p",
            header: "السعر",
            render: (r) => (
              <SaudiRiyalAmount
                amount={r.isFree ? 0 : Number(r.price)}
                fractionDigits={0}
              />
            ),
          },
          {
            key: "st",
            header: "الحالة",
            render: (r) => (
              <Badge tone={courseStatusTone(r.status)}>
                {courseStatusLabel(r.status)}
              </Badge>
            ),
          },
          {
            key: "a",
            header: "",
            render: (r) => (
              <div style={{ display: "flex", gap: 6 }}>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busyId === r.id}
                  onClick={() => openEdit(r)}
                >
                  تعديل
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busyId === r.id}
                  onClick={() => togglePublish(r)}
                >
                  {r.status === "PUBLISHED" ? "إخفاء" : "نشر"}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busyId === r.id}
                  onClick={() => removeCourse(r)}
                >
                  حذف
                </Button>
              </div>
            ),
          },
        ]}
        rows={rows}
      />
      {!rows.length ? (
        <AdminEmpty text="لا توجد معسكرات محفوظة حالياً." />
      ) : null}
    </Container>
  );
}

type AdminBlogPost = {
  id: string;
  title: string;
  slug: string;
  status: string;
  excerpt?: string | null;
  // المتن والغلاف مطلوبان للتحرير: `listAllForAdmin` يعيد الصفّ كاملاً.
  content?: string | null;
  coverImageUrl?: string | null;
  author?: { fullName?: string | null } | null;
  category?: { name?: string | null } | null;
};

const EMPTY_BLOG_POSTS: AdminBlogPost[] = [];
const EMPTY_POST_FORM = {
  title: "",
  slug: "",
  excerpt: "",
  content: "",
  /*
   * غلاف المقال.
   *
   * العمود `coverImageUrl` موجود في القاعدة، و`blog.dto.ts` يقبله، و`seo`
   * يضعه في `og:image`، و`postCover` يفضّله على الصورة الاحتياطية — والحقل
   * الوحيد الناقص كان هذا: نموذج الأدمن لم يرسله قطّ. فكل مقال في المدوّنة
   * يظهر بإحدى أربع صور منسَّقة، ويُشارَك في واتساب بلا صورته.
   */
  coverImageUrl: "",
  status: "DRAFT" as string,
};

export function AdminBlog() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_POST_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  // غلافٌ لم يُعتمد بعد يقفل «نشر المقال» — وإلا نُشر المقال بلا صورته.
  const [coverBusy, setCoverBusy] = useState(false);
  const postsResource = useBackendResource({
    path: "/blog/admin/posts",
    initial: EMPTY_BLOG_POSTS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل مقالات المدونة",
  });
  const posts = postsResource.data;
  const reload = postsResource.retry;

  async function run(id: string, action: () => Promise<unknown>) {
    setBusyId(id);
    setError(null);
    try {
      await action();
      reload();
    } catch {
      setError("تعذّر تنفيذ العملية. تأكد من صلاحيات الإدارة.");
    } finally {
      setBusyId(null);
    }
  }

  function togglePublish(post: AdminBlogPost) {
    const status = post.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED";
    void run(post.id, () => backendPatch(`/blog/posts/${post.id}`, { status }));
  }

  function removePost(post: AdminBlogPost) {
    if (!window.confirm(`حذف المقال «${post.title}»؟`)) return;
    void run(post.id, () => backendDelete(`/blog/posts/${post.id}`));
  }

  /*
   * تحرير مقال قائم.
   *
   * كانت الشاشة تُنشئ وتنشر وتحذف فقط — بلا تعديل. فمقالٌ فيه خطأ إملائي في
   * عنوانه لا يُصلَح إلا بحذفه وإعادة كتابته (وضياع تعليقاته ومشاهداته
   * ورابطه). وبعد إضافة الغلاف صار الأثر أوضح: كل مقال نُشر قبل اليوم لا
   * يمكن أن ينال غلافاً أبداً. و`PATCH /blog/posts/:id` يقبل الحقول كلّها
   * منذ البداية (`updatePostSchema = createPostSchema.partial()`).
   */
  function openEditPost(post: AdminBlogPost) {
    setEditingId(post.id);
    setForm({
      title: post.title,
      slug: post.slug,
      excerpt: post.excerpt ?? "",
      content: post.content ?? "",
      coverImageUrl: post.coverImageUrl ?? "",
      status: post.status,
    });
    setShowForm(true);
    setError(null);
  }

  function openCreatePost() {
    setEditingId(null);
    setForm(EMPTY_POST_FORM);
    setShowForm(true);
    setError(null);
  }

  async function savePost() {
    setError(null);
    if (
      form.title.trim().length < 3 ||
      !/^[a-z0-9-]+$/.test(form.slug.trim()) ||
      form.content.trim().length < 1
    ) {
      setError(
        "العنوان (٣ أحرف+)، الـ slug (أحرف صغيرة/أرقام/شرطات)، والمحتوى مطلوبة.",
      );
      return;
    }
    setBusyId(editingId ?? "new");
    try {
      const body = {
        title: form.title.trim(),
        slug: form.slug.trim(),
        excerpt: form.excerpt.trim() || undefined,
        content: form.content.trim(),
        coverImageUrl: form.coverImageUrl || undefined,
        status: form.status,
      };
      if (editingId) await backendPatch(`/blog/posts/${editingId}`, body);
      else await backendPost("/blog/posts", body);
      setForm(EMPTY_POST_FORM);
      setEditingId(null);
      setShowForm(false);
      reload();
    } catch {
      setError(
        editingId
          ? "تعذّر حفظ التعديلات. قد يكون الـ slug مستخدماً في مقال آخر."
          : "تعذّر إنشاء المقال. قد يكون الـ slug مستخدماً مسبقاً.",
      );
    } finally {
      setBusyId(null);
    }
  }

  if (postsResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="إدارة المدونة" />
        <DashboardResourceState
          state={postsResource}
          emptyTitle="لا توجد مقالات"
          onRetry={postsResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container>
      <PageHeader
        title="إدارة المدونة"
        actions={
          <Button
            variant="primary"
            onClick={
              showForm ? () => setShowForm(false) : () => openCreatePost()
            }
          >
            {showForm ? "إلغاء" : "مقال جديد +"}
          </Button>
        }
      />
      {error ? <AdminEmpty text={error} /> : null}
      {showForm ? (
        <Card style={{ marginBottom: 16, display: "grid", gap: 12 }}>
          <div
            style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}
          >
            <InputField
              label="عنوان المقال"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
            <InputField
              label="slug (إنجليزي)"
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value })}
              placeholder="my-post"
            />
          </div>
          <InputField
            label="مقتطف قصير (اختياري)"
            value={form.excerpt}
            onChange={(e) => setForm({ ...form, excerpt: e.target.value })}
          />
          <TextAreaField
            label="المحتوى"
            value={form.content}
            onChange={(e) => setForm({ ...form, content: e.target.value })}
            rows={6}
          />
          <ImageUploader
            label="غلاف المقال (اختياري)"
            spec="blogCover"
            value={form.coverImageUrl || null}
            onChange={(url) => setForm({ ...form, coverImageUrl: url ?? "" })}
            onBusyChange={setCoverBusy}
          />
          <label style={{ display: "grid", gap: 4, maxWidth: 200 }}>
            <span className="etra-small" style={{ fontWeight: 700 }}>
              الحالة
            </span>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
            >
              <option value="DRAFT">مسودة</option>
              <option value="PUBLISHED">منشور</option>
            </select>
          </label>
          <div>
            <Button
              variant="primary"
              onClick={savePost}
              disabled={busyId !== null || coverBusy}
            >
              {busyId !== null
                ? "جارٍ الحفظ..."
                : coverBusy
                  ? "اعتمد الغلاف أولاً"
                  : editingId
                    ? "حفظ التعديلات"
                    : "نشر المقال"}
            </Button>
          </div>
        </Card>
      ) : null}
      <Table
        rowKey={(r) => r.id}
        columns={[
          { key: "t", header: "العنوان", render: (r) => r.title },
          {
            key: "au",
            header: "الكاتب",
            render: (r) => r.author?.fullName ?? "—",
          },
          {
            key: "st",
            header: "الحالة",
            render: (r) => (
              <Badge tone={r.status === "PUBLISHED" ? "success" : "gray"}>
                {statusLabel(r.status)}
              </Badge>
            ),
          },
          {
            key: "a",
            header: "",
            render: (r) => (
              <div style={{ display: "flex", gap: 6 }}>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busyId === r.id}
                  onClick={() => openEditPost(r)}
                >
                  تعديل
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busyId === r.id}
                  onClick={() => togglePublish(r)}
                >
                  {r.status === "PUBLISHED" ? "إلغاء النشر" : "نشر"}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busyId === r.id}
                  onClick={() => removePost(r)}
                >
                  حذف
                </Button>
              </div>
            ),
          },
        ]}
        rows={posts}
      />
      {!posts.length ? <AdminEmpty text="لا توجد مقالات محفوظة بعد." /> : null}
    </Container>
  );
}
