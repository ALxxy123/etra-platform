import { useMemo, useState } from "react";
import { Landmark, TrendingUp, Users, Wallet } from "lucide-react";
import { Button } from "../../components/Button/Button";
import { Container } from "../../components/Container/Container";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { StatCard } from "../../components/StatCard/StatCard";
import { Table } from "../../components/Table/Table";
import { datedFileName, downloadCsv } from "../../lib/csv";
import { formatArNumber } from "../../lib/formatAr";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import { AdminEmpty, EMPTY_PAYMENT_SUMMARY } from "./shared";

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
