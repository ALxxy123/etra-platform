import { useMemo, useState } from "react";
import { CalendarDays, Landmark, ReceiptText, Wallet } from "lucide-react";
import { Button } from "../../components/Button/Button";
import { Container } from "../../components/Container/Container";
import { SelectField } from "../../components/InputField/InputField";
import { Modal } from "../../components/Modal/Modal";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { StatCard } from "../../components/StatCard/StatCard";
import { Table } from "../../components/Table/Table";
import { datedFileName, downloadCsv } from "../../lib/csv";
import { formatArNumber } from "../../lib/formatAr";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import { AdminEmpty } from "./shared";

/**
 * كل حقل هنا يردّه `GET /reports/admin/mentors/payouts` و
 * `GET /reports/admin/mentors/:id/monthly` فعلاً. الشهر بتوقيت الرياض
 * والحصة المثبَّتة وقت الشراء — لا يُحسب شيء في المتصفّح عدا اختيار الشهر.
 */
type PayoutRow = {
  mentorId: string | null;
  name: string;
  email: string | null;
  monthSales: number;
  monthRevenue: number;
  monthShare: number;
  totalSales: number;
  totalRevenue: number;
  totalShare: number;
};

type PayoutsReport = {
  month: string;
  mentorSharePct: number;
  firstMonth: string | null;
  items: PayoutRow[];
  totals: {
    monthSales: number;
    monthRevenue: number;
    monthShare: number;
    totalRevenue: number;
    totalShare: number;
  };
};

type MentorHistory = {
  mentor: { id: string; fullName: string; email: string } | null;
  months: Array<{
    month: string;
    sales: number;
    revenue: number;
    share: number;
  }>;
  totals: { sales: number; revenue: number; share: number };
};

const EMPTY_PAYOUTS: PayoutsReport = {
  month: "",
  mentorSharePct: 0,
  firstMonth: null,
  items: [],
  totals: {
    monthSales: 0,
    monthRevenue: 0,
    monthShare: 0,
    totalRevenue: 0,
    totalShare: 0,
  },
};

const EMPTY_HISTORY: MentorHistory = {
  mentor: null,
  months: [],
  totals: { sales: 0, revenue: 0, share: 0 },
};

const REPORT_TZ = "Asia/Riyadh";

/** مفتاح `YYYY-MM` للحظة بتوقيت الرياض — مطابق لما يحسبه الخادم. */
export function riyadhMonthKey(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    timeZone: REPORT_TZ,
  }).formatToParts(value);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  return `${year}-${month}`;
}

/** من أول شهر إلى الشهر الجاري، الأحدث أولاً. */
export function monthOptions(first: string | null, current: string): string[] {
  const start = first && first <= current ? first : current;
  const [startYear, startMonth] = start.split("-").map(Number) as [
    number,
    number,
  ];
  const [endYear, endMonth] = current.split("-").map(Number) as [
    number,
    number,
  ];
  const months: string[] = [];
  let year = startYear;
  let month = startMonth;
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months.reverse();
}

/** ميلادي صراحةً: `ar-SA` الافتراضي يعرض الهجري فيلتبس «أكتوبر» بشهر آخر. */
export function monthLabel(key: string): string {
  const [year, month] = key.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat("ar-SA-u-ca-gregory", {
    year: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 15)));
}

export function MentorPayouts() {
  const currentMonth = useMemo(() => riyadhMonthKey(new Date()), []);
  const [month, setMonth] = useState(currentMonth);
  const [onlyActive, setOnlyActive] = useState(true);
  const [historyFor, setHistoryFor] = useState<PayoutRow | null>(null);

  const resource = useBackendResource({
    path: `/reports/admin/mentors/payouts?month=${month}`,
    initial: EMPTY_PAYOUTS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل مستحقات المرشدين",
  });
  const history = useBackendResource({
    path: historyFor?.mentorId
      ? `/reports/admin/mentors/${historyFor.mentorId}/monthly`
      : null,
    initial: EMPTY_HISTORY,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل سجلّ المرشد الشهري",
  });

  const report = resource.data;
  const months = useMemo(
    () => monthOptions(report.firstMonth, currentMonth),
    [report.firstMonth, currentMonth],
  );
  // الشهر المختار قد لا يكون في القائمة قبل وصول `firstMonth`؛ نُبقيه ظاهراً.
  const selectable = months.includes(month) ? months : [month, ...months];
  const index = selectable.indexOf(month);

  const rows = onlyActive
    ? report.items.filter((row) => row.monthSales > 0)
    : report.items;

  function exportCsv() {
    downloadCsv(
      datedFileName(`etra-mentor-payouts-${month}`),
      [
        "الشهر",
        "المرشد",
        "البريد",
        "مبيعات الشهر",
        "إيراد الشهر",
        "مستحق الشهر",
        "إجمالي المبيعات",
        "إجمالي الإيراد",
        "إجمالي الدخل منذ البداية",
      ],
      rows.map((row) => [
        month,
        row.name,
        row.email ?? "",
        row.monthSales,
        row.monthRevenue,
        row.monthShare,
        row.totalSales,
        row.totalRevenue,
        row.totalShare,
      ]),
    );
  }

  return (
    <Container>
      <PageHeader
        title="مستحقات المرشدين"
        subtitle="كم يُحوَّل لكل مرشد عن كل شهر، وإجمالي ما دخل له من المنصة."
        actions={
          <Button
            size="sm"
            variant="secondary"
            disabled={!rows.length}
            onClick={exportCsv}
          >
            تصدير الشهر CSV
          </Button>
        }
      />

      <div
        style={{
          display: "flex",
          gap: 8,
          flexWrap: "wrap",
          alignItems: "flex-end",
          marginBottom: 16,
        }}
      >
        <style>{".etra-payouts-month{flex:0 1 240px;min-width:180px}"}</style>
        <SelectField
          label="الشهر"
          className="etra-payouts-month"
          value={month}
          onChange={(event) => setMonth(event.target.value)}
        >
          {selectable.map((key) => (
            <option key={key} value={key}>
              {monthLabel(key)}
            </option>
          ))}
        </SelectField>
        <Button
          size="sm"
          variant="ghost"
          disabled={index >= selectable.length - 1}
          onClick={() => setMonth(selectable[index + 1]!)}
        >
          الشهر السابق
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={index <= 0}
          onClick={() => setMonth(selectable[index - 1]!)}
        >
          الشهر التالي
        </Button>
        <label
          className="etra-small"
          style={{ display: "flex", gap: 6, alignItems: "center" }}
        >
          <input
            type="checkbox"
            checked={onlyActive}
            onChange={(event) => setOnlyActive(event.target.checked)}
          />
          من لهم مبيعات في هذا الشهر فقط
        </label>
      </div>

      <DashboardResourceState
        state={resource}
        emptyTitle="لا توجد بيانات"
        onRetry={resource.retry}
      >
        {() => (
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
                icon={<Wallet size={18} strokeWidth={1.8} aria-hidden />}
                label={`مستحقات ${monthLabel(report.month)}`}
                value={<SaudiRiyalAmount amount={report.totals.monthShare} />}
              />
              <StatCard
                icon={<ReceiptText size={18} strokeWidth={1.8} aria-hidden />}
                label="إيراد الشهر"
                value={<SaudiRiyalAmount amount={report.totals.monthRevenue} />}
              />
              <StatCard
                icon={<CalendarDays size={18} strokeWidth={1.8} aria-hidden />}
                label="مبيعات الشهر"
                value={formatArNumber(report.totals.monthSales)}
              />
              <StatCard
                icon={<Landmark size={18} strokeWidth={1.8} aria-hidden />}
                label="إجمالي دخل المرشدين منذ البداية"
                value={<SaudiRiyalAmount amount={report.totals.totalShare} />}
              />
            </div>

            <p className="etra-small" style={{ marginTop: 16 }}>
              النسبة الحالية {formatArNumber(report.mentorSharePct)}٪، لكن حصة
              كل عملية مثبّتة وقت الشراء. الشهر بتوقيت الرياض ويُحسب من تاريخ
              الدفع؛ الدفعات المستردّة لا تدخل الأرقام، فإن حوّلتَ حصةً ثم
              استُردّت الدفعة فسوِّها يدوياً.
            </p>

            <div style={{ marginTop: 16 }}>
              <Table
                rowKey={(row) => row.mentorId ?? "platform"}
                columns={[
                  { key: "n", header: "المرشد", render: (row) => row.name },
                  {
                    key: "ms",
                    header: "مبيعات الشهر",
                    render: (row) => formatArNumber(row.monthSales),
                  },
                  {
                    key: "mr",
                    header: "إيراد الشهر",
                    render: (row) => (
                      <SaudiRiyalAmount amount={row.monthRevenue} />
                    ),
                  },
                  {
                    key: "mh",
                    header: "مستحق التحويل لهذا الشهر",
                    render: (row) => (
                      <strong>
                        <SaudiRiyalAmount amount={row.monthShare} />
                      </strong>
                    ),
                  },
                  {
                    key: "ts",
                    header: "إجمالي المبيعات",
                    render: (row) => formatArNumber(row.totalSales),
                  },
                  {
                    key: "th",
                    header: "إجمالي دخله من المنصة",
                    render: (row) => (
                      <SaudiRiyalAmount amount={row.totalShare} />
                    ),
                  },
                  {
                    key: "h",
                    header: "سجلّ الأشهر",
                    render: (row) =>
                      row.mentorId ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setHistoryFor(row)}
                        >
                          عرض
                        </Button>
                      ) : (
                        "—"
                      ),
                  },
                ]}
                rows={rows}
              />
              {!rows.length ? (
                <AdminEmpty text="لا مبيعات معسكرات في هذا الشهر." />
              ) : null}
            </div>
          </>
        )}
      </DashboardResourceState>

      <Modal
        open={historyFor !== null}
        size="lg"
        title={historyFor ? `سجلّ ${historyFor.name} الشهري` : ""}
        onClose={() => setHistoryFor(null)}
        footer={
          <Button variant="secondary" onClick={() => setHistoryFor(null)}>
            إغلاق
          </Button>
        }
      >
        <DashboardResourceState
          state={history}
          emptyTitle="لا مبيعات"
          onRetry={history.retry}
        >
          {(data) => (
            <>
              <p className="etra-small">
                إجمالي دخله من المنصة:{" "}
                <strong>
                  <SaudiRiyalAmount amount={data.totals.share} />
                </strong>{" "}
                من {formatArNumber(data.totals.sales)} مبيعة.
              </p>
              <Table
                rowKey={(row) => row.month}
                columns={[
                  {
                    key: "m",
                    header: "الشهر",
                    render: (row) => monthLabel(row.month),
                  },
                  {
                    key: "s",
                    header: "المبيعات",
                    render: (row) => formatArNumber(row.sales),
                  },
                  {
                    key: "r",
                    header: "الإيراد",
                    render: (row) => <SaudiRiyalAmount amount={row.revenue} />,
                  },
                  {
                    key: "h",
                    header: "الحصة",
                    render: (row) => <SaudiRiyalAmount amount={row.share} />,
                  },
                ]}
                rows={data.months}
              />
              {!data.months.length ? (
                <AdminEmpty text="لا مبيعات لهذا المرشد بعد." />
              ) : null}
            </>
          )}
        </DashboardResourceState>
      </Modal>
    </Container>
  );
}

export default MentorPayouts;
