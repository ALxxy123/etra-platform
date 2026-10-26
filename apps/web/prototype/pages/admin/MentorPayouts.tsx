import { useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Info,
  Landmark,
  ReceiptText,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Button } from "../../components/Button/Button";
import { Container } from "../../components/Container/Container";
import { InputField, SelectField } from "../../components/InputField/InputField";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { Table } from "../../components/Table/Table";
import { datedFileName, downloadCsv } from "../../lib/csv";
import { formatArNumber } from "../../lib/formatAr";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import "./mentorPayouts.css";
import { AdminEmpty } from "./shared";
import {
  monthLabel,
  monthOptions,
  payoutsBase,
  riyadhMonthKey,
} from "./mentorPayoutsShared";

/**
 * كل حقل هنا يردّه `GET /reports/admin/mentors/payouts` فعلاً. الشهر بتوقيت
 * الرياض والحصة المثبَّتة وقت الشراء — المتصفّح يختار الشهر ويرشّح بالاسم فقط.
 */
type PayoutRow = {
  mentorId: string | null;
  name: string;
  email: string | null;
  monthSales: number;
  monthRevenue: number;
  monthShare: number;
  monthPlatformShare: number;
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
    monthPlatformShare: number;
    totalSales: number;
    totalRevenue: number;
    totalShare: number;
  };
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
    monthPlatformShare: 0,
    totalSales: 0,
    totalRevenue: 0,
    totalShare: 0,
  },
};

export function PayoutStat({
  icon,
  label,
  value,
  hint,
  primary = false,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  primary?: boolean;
}) {
  return (
    <article className={`payouts-stat ${primary ? "payouts-stat--primary" : ""}`.trim()}>
      <div className="payouts-stat__label">
        <span className="payouts-stat__icon" aria-hidden>
          {icon}
        </span>
        {label}
      </div>
      <div className="payouts-stat__value">{value}</div>
      {hint ? <div className="payouts-stat__hint">{hint}</div> : null}
    </article>
  );
}

export function MentorPayouts() {
  const { pathname } = useLocation();
  const base = payoutsBase(pathname);
  const currentMonth = useMemo(() => riyadhMonthKey(new Date()), []);
  const [month, setMonth] = useState(currentMonth);
  const [onlyActive, setOnlyActive] = useState(true);
  const [search, setSearch] = useState("");

  const resource = useBackendResource({
    path: `/reports/admin/mentors/payouts?month=${month}`,
    initial: EMPTY_PAYOUTS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل مستحقات المرشدين",
  });

  const report = resource.data;
  const months = useMemo(
    () => monthOptions(report.firstMonth, currentMonth),
    [report.firstMonth, currentMonth],
  );
  // الشهر المختار قد لا يكون في القائمة قبل وصول `firstMonth`؛ نُبقيه ظاهراً.
  const selectable = months.includes(month) ? months : [month, ...months];
  const index = selectable.indexOf(month);

  const needle = search.trim().toLocaleLowerCase("ar");
  const rows = report.items.filter(
    (row) =>
      (!onlyActive || row.monthSales > 0) &&
      (!needle ||
        row.name.toLocaleLowerCase("ar").includes(needle) ||
        (row.email ?? "").toLowerCase().includes(needle)),
  );

  function exportCsv() {
    downloadCsv(
      datedFileName(`etra-mentor-payouts-${month}`),
      [
        "الشهر",
        "المرشد",
        "البريد",
        "مبيعات الشهر",
        "إيراد الشهر",
        "مستحق المرشد للشهر",
        "حصة المنصة للشهر",
        "إجمالي المبيعات",
        "إجمالي الإيراد",
        "إجمالي دخل المرشد",
      ],
      rows.map((row) => [
        month,
        row.name,
        row.email ?? "",
        row.monthSales,
        row.monthRevenue,
        row.monthShare,
        row.monthPlatformShare,
        row.totalSales,
        row.totalRevenue,
        row.totalShare,
      ]),
    );
  }

  const detailLink = (row: PayoutRow) =>
    row.mentorId ? `${base}/${row.mentorId}?month=${month}` : null;

  return (
    <Container>
      <PageHeader
        title="مستحقات المرشدين"
        subtitle="كم يُحوَّل لكل مرشد عن كل شهر، ومن اشترى منه ومتى، وإجمالي ما دخل له من المنصة."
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

      <div className="payouts-toolbar">
        <SelectField
          label="الشهر"
          className="payouts-toolbar__month"
          value={month}
          onChange={(event) => setMonth(event.target.value)}
        >
          {selectable.map((key) => (
            <option key={key} value={key}>
              {monthLabel(key)}
              {key === currentMonth ? " (الشهر الجاري)" : ""}
            </option>
          ))}
        </SelectField>
        <div className="payouts-toolbar__nav">
          <Button
            size="sm"
            variant="ghost"
            aria-label="الشهر السابق"
            disabled={index >= selectable.length - 1}
            onClick={() => setMonth(selectable[index + 1]!)}
          >
            <ChevronRight size={16} aria-hidden /> الشهر السابق
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label="الشهر التالي"
            disabled={index <= 0}
            onClick={() => setMonth(selectable[index - 1]!)}
          >
            الشهر التالي <ChevronLeft size={16} aria-hidden />
          </Button>
        </div>
        <InputField
          label="بحث عن مرشد"
          className="payouts-toolbar__search"
          type="search"
          placeholder="الاسم أو البريد"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <label className="payouts-toolbar__toggle">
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
            <div className="payouts-stats">
              <PayoutStat
                primary
                icon={<Wallet size={16} strokeWidth={1.8} />}
                label={`مستحقات ${monthLabel(report.month)}`}
                value={<SaudiRiyalAmount amount={report.totals.monthShare} />}
                hint="المبلغ الواجب تحويله للمرشدين عن هذا الشهر"
              />
              <PayoutStat
                icon={<ReceiptText size={16} strokeWidth={1.8} />}
                label="إيراد الشهر"
                value={<SaudiRiyalAmount amount={report.totals.monthRevenue} />}
                hint={`${formatArNumber(report.totals.monthSales)} عملية شراء`}
              />
              <PayoutStat
                icon={<Landmark size={16} strokeWidth={1.8} />}
                label="حصة المنصة للشهر"
                value={
                  <SaudiRiyalAmount amount={report.totals.monthPlatformShare} />
                }
                hint={`النسبة الحالية للمرشد ${formatArNumber(report.mentorSharePct)}٪`}
              />
              <PayoutStat
                icon={<TrendingUp size={16} strokeWidth={1.8} />}
                label="منذ البداية"
                value={<SaudiRiyalAmount amount={report.totals.totalRevenue} />}
                hint={
                  <>
                    للمرشدين{" "}
                    <SaudiRiyalAmount amount={report.totals.totalShare} /> من{" "}
                    {formatArNumber(report.totals.totalSales)} عملية
                  </>
                }
              />
            </div>

            <p className="payouts-note">
              <Info size={16} aria-hidden />
              <span>
                حصة كل عملية مثبّتة وقت الشراء، فتغيير النسبة لاحقاً لا يغيّر ما
                بيع. الشهر بتوقيت الرياض ويُحسب من تاريخ الدفع، والدفعات
                المستردّة لا تدخل الأرقام — إن حوّلتَ حصةً ثم استُردّت دفعتها
                فستجدها مُعلَّمة في تفاصيل المرشد لتسويتها.
              </span>
            </p>

            <section className="payouts-section">
              <div className="payouts-section__head">
                <h2 className="payouts-section__title">المرشدون</h2>
                <span className="payouts-section__meta">
                  {formatArNumber(rows.length)} من{" "}
                  {formatArNumber(report.items.length)} · اضغط اسم المرشد لرؤية
                  من اشترى ومتى
                </span>
              </div>
              <Table
                className="payouts-sales"
                rowKey={(row) => row.mentorId ?? "platform"}
                columns={[
                  {
                    key: "n",
                    header: "المرشد",
                    render: (row) => {
                      const to = detailLink(row);
                      return (
                        <div className="payouts-person">
                          {to ? (
                            <Link to={to}>{row.name}</Link>
                          ) : (
                            <strong>{row.name}</strong>
                          )}
                          {row.email ? <small>{row.email}</small> : null}
                        </div>
                      );
                    },
                  },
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
                    header: "مستحق التحويل",
                    render: (row) => (
                      <span className="payouts-amount--strong">
                        <SaudiRiyalAmount amount={row.monthShare} />
                      </span>
                    ),
                  },
                  {
                    key: "mp",
                    header: "حصة المنصة",
                    render: (row) => (
                      <SaudiRiyalAmount amount={row.monthPlatformShare} />
                    ),
                  },
                  {
                    key: "th",
                    header: "دخله منذ البداية",
                    render: (row) => (
                      <div className="payouts-person">
                        <SaudiRiyalAmount amount={row.totalShare} />
                        <span className="payouts-muted">
                          {formatArNumber(row.totalSales)} عملية
                        </span>
                      </div>
                    ),
                  },
                  {
                    key: "d",
                    header: "",
                    render: (row) => {
                      const to = detailLink(row);
                      return to ? (
                        <Button size="sm" variant="ghost" to={to}>
                          التفاصيل
                        </Button>
                      ) : (
                        <span className="payouts-muted">بلا مرشد</span>
                      );
                    },
                  },
                ]}
                rows={rows}
              />
              <ul className="payouts-sale-cards">
                {rows.map((row) => {
                  const to = detailLink(row);
                  return (
                    <li key={row.mentorId ?? "platform"} className="payouts-sale-card">
                      <div className="payouts-sale-card__top">
                        <div className="payouts-person">
                          {to ? <Link to={to}>{row.name}</Link> : <strong>{row.name}</strong>}
                          {row.email ? <small>{row.email}</small> : null}
                        </div>
                        {to ? (
                          <Button size="sm" variant="ghost" to={to}>
                            التفاصيل
                          </Button>
                        ) : null}
                      </div>
                      <dl className="payouts-sale-card__facts">
                        <div>
                          <dt>مستحق التحويل</dt>
                          <dd className="payouts-amount--strong">
                            <SaudiRiyalAmount amount={row.monthShare} />
                          </dd>
                        </div>
                        <div>
                          <dt>مبيعات الشهر</dt>
                          <dd>{formatArNumber(row.monthSales)}</dd>
                        </div>
                        <div>
                          <dt>إيراد الشهر</dt>
                          <dd>
                            <SaudiRiyalAmount amount={row.monthRevenue} />
                          </dd>
                        </div>
                        <div>
                          <dt>دخله منذ البداية</dt>
                          <dd>
                            <SaudiRiyalAmount amount={row.totalShare} />
                          </dd>
                        </div>
                      </dl>
                    </li>
                  );
                })}
              </ul>
              {!rows.length ? (
                <AdminEmpty
                  text={
                    needle
                      ? "لا مرشد يطابق البحث."
                      : "لا مبيعات معسكرات في هذا الشهر."
                  }
                />
              ) : null}
            </section>
          </>
        )}
      </DashboardResourceState>
    </Container>
  );
}

export default MentorPayouts;
