import { useMemo, useState } from "react";
import { useLocation, useParams, useSearchParams, Link } from "react-router-dom";
import {
  ArrowRight,
  BadgePercent,
  Info,
  Landmark,
  ReceiptText,
  RotateCcw,
  Wallet,
} from "lucide-react";
import { Badge } from "../../components/Badge/Badge";
import { Button } from "../../components/Button/Button";
import { Container } from "../../components/Container/Container";
import { SelectField } from "../../components/InputField/InputField";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { Table } from "../../components/Table/Table";
import { backendErrorMessage, backendGet } from "../../lib/backendClient";
import { datedFileName, downloadCsv } from "../../lib/csv";
import { formatArNumber } from "../../lib/formatAr";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import "./mentorPayouts.css";
import { AdminEmpty } from "./shared";
import { PayoutStat } from "./MentorPayouts";
import {
  PROVIDER_LABELS,
  isMonthKey,
  monthLabel,
  monthOptions,
  payoutsBase,
  riyadhDate,
  riyadhMonthKey,
  riyadhShortDate,
  riyadhStamp,
  riyadhTime,
} from "./mentorPayoutsShared";

/** كل حقل هنا يردّه `GET /reports/admin/mentors/:id/sales` و`/monthly`. */
type SaleRow = {
  id: string;
  status: "PAID" | "REFUNDED";
  provider: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  courseTitle: string;
  isGift?: boolean;
  giftRecipientEmail?: string | null;
  amount: number;
  listPrice: number | null;
  discount: number;
  couponCode: string | null;
  sharePct: number | null;
  share: number;
  paidAt: string;
  refundedAt: string | null;
};

type SalesReport = {
  mentor: { id: string; fullName: string; email: string; deleted: boolean } | null;
  month: string | null;
  summary: {
    sales: number;
    revenue: number;
    share: number;
    platformShare: number;
    discounts: number;
    refundedCount: number;
    refundedAmount: number;
    refundedShare: number;
  };
  courses: Array<{
    courseId: string | null;
    title: string;
    sales: number;
    revenue: number;
    share: number;
  }>;
  rows: SaleRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

type MentorHistory = {
  months: Array<{ month: string; sales: number; revenue: number; share: number }>;
  totals: { sales: number; revenue: number; share: number };
};

const EMPTY_SALES: SalesReport = {
  mentor: null,
  month: null,
  summary: {
    sales: 0,
    revenue: 0,
    share: 0,
    platformShare: 0,
    discounts: 0,
    refundedCount: 0,
    refundedAmount: 0,
    refundedShare: 0,
  },
  courses: [],
  rows: [],
  total: 0,
  page: 1,
  pageSize: 25,
  totalPages: 0,
};

const EMPTY_HISTORY: MentorHistory = {
  months: [],
  totals: { sales: 0, revenue: 0, share: 0 },
};

const ALL = "all";
const PAGE_SIZE = 25;

function salesPath(mentorId: string, period: string, page: number, pageSize: number) {
  const month = period === ALL ? "" : `&month=${period}`;
  return `/reports/admin/mentors/${mentorId}/sales?page=${page}&pageSize=${pageSize}${month}`;
}

function SaleProduct({ row }: { row: SaleRow }) {
  return (
    <div className="payouts-person">
      <span>{row.courseTitle}</span>
      {(row.isGift ?? Boolean(row.giftRecipientEmail)) ? <span><Badge tone="info">إهداء</Badge></span> : null}
      {row.giftRecipientEmail ? <small>{row.giftRecipientEmail}</small> : null}
    </div>
  );
}

export function MentorPayoutDetail() {
  const { mentorId = "" } = useParams<{ mentorId: string }>();
  const { pathname } = useLocation();
  const base = payoutsBase(pathname);
  const [params, setParams] = useSearchParams();
  const currentMonth = useMemo(() => riyadhMonthKey(new Date()), []);
  const requested = params.get("month");
  const period = requested === ALL ? ALL : isMonthKey(requested) ? requested : currentMonth;
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const sales = useBackendResource<SalesReport>({
    path: mentorId ? salesPath(mentorId, period, page, PAGE_SIZE) : null,
    initial: EMPTY_SALES,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل مبيعات المرشد",
  });
  const history = useBackendResource<MentorHistory>({
    path: mentorId ? `/reports/admin/mentors/${mentorId}/monthly` : null,
    initial: EMPTY_HISTORY,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل سجلّ الأشهر",
  });

  const firstMonth = history.data.months.at(-1)?.month ?? null;
  const months = monthOptions(firstMonth, currentMonth);
  const selectable = period === ALL || months.includes(period) ? months : [period, ...months];
  const maxShare = Math.max(0, ...history.data.months.map((row) => row.share));

  function choose(next: string) {
    setPage(1);
    setParams(next === currentMonth ? {} : { month: next }, { replace: true });
  }

  const data = sales.data;
  const mentorName = data.mentor?.fullName ?? "المرشد";
  const periodLabel = period === ALL ? "كل الفترات" : monthLabel(period);

  /** يصدّر كل عمليات الفترة لا الصفحة المعروضة وحدها. */
  async function exportCsv() {
    setExporting(true);
    setExportError(null);
    try {
      const all: SaleRow[] = [];
      let current = 1;
      let pages = 1;
      do {
        const chunk = await backendGet<SalesReport>(salesPath(mentorId, period, current, 100));
        all.push(...chunk.rows);
        pages = chunk.totalPages;
        current += 1;
      } while (current <= pages);
      downloadCsv(
        datedFileName(`etra-mentor-sales-${period}`),
        [
          "المرشد",
          "التاريخ والوقت (الرياض)",
          "المشتري",
          "بريد المشتري",
          "المعسكر",
          "السعر قبل الخصم",
          "الخصم",
          "الكوبون",
          "المدفوع",
          "نسبة المرشد",
          "حصة المرشد",
          "طريقة الدفع",
          "الحالة",
          "نوع العملية",
          "بريد مستلم الإهداء",
        ],
        all.map((row) => [
          mentorName,
          riyadhStamp(row.paidAt),
          row.studentName,
          row.studentEmail,
          row.courseTitle,
          row.listPrice ?? row.amount,
          row.discount,
          row.couponCode ?? "",
          row.amount,
          row.sharePct ?? "",
          row.share,
          PROVIDER_LABELS[row.provider] ?? row.provider,
          row.status === "REFUNDED" ? "مستردّة" : "مدفوعة",
          (row.isGift ?? Boolean(row.giftRecipientEmail)) ? "إهداء" : "",
          row.giftRecipientEmail ?? "",
        ]),
      );
    } catch (error) {
      setExportError(backendErrorMessage(error, "تعذّر تصدير المبيعات."));
    } finally {
      setExporting(false);
    }
  }

  return (
    <Container>
      <Link to={base} className="payouts-back">
        <ArrowRight size={16} aria-hidden /> كل المرشدين
      </Link>

      <header className="payouts-hero">
        <span className="payouts-hero__avatar" aria-hidden>
          {mentorName.trim().charAt(0) || "؟"}
        </span>
        <div className="payouts-hero__text">
          <h1 className="payouts-hero__name">{mentorName}</h1>
          {data.mentor?.email ? (
            <span className="payouts-hero__email">{data.mentor.email}</span>
          ) : null}
          {data.mentor?.deleted ? <Badge tone="gray">حساب محذوف</Badge> : null}
        </div>
      </header>

      <div className="payouts-toolbar">
        <SelectField
          label="الفترة"
          className="payouts-toolbar__month"
          value={period}
          onChange={(event) => choose(event.target.value)}
        >
          <option value={ALL}>كل الفترات</option>
          {selectable.map((key) => (
            <option key={key} value={key}>
              {monthLabel(key)}
              {key === currentMonth ? " (الشهر الجاري)" : ""}
            </option>
          ))}
        </SelectField>
        <Button
          size="sm"
          variant="secondary"
          disabled={exporting || !data.total}
          onClick={() => void exportCsv()}
        >
          {exporting ? "جارٍ التصدير…" : "تصدير المبيعات CSV"}
        </Button>
        {exportError ? (
          <p role="alert" className="payouts-muted">
            {exportError}
          </p>
        ) : null}
      </div>

      <DashboardResourceState state={sales} emptyTitle="لا بيانات" onRetry={sales.retry}>
        {() => (
          <>
            <div className="payouts-stats">
              <PayoutStat
                primary
                icon={<Wallet size={16} strokeWidth={1.8} />}
                label={`مستحق المرشد — ${periodLabel}`}
                value={<SaudiRiyalAmount amount={data.summary.share} />}
                hint={
                  period === ALL
                    ? "كل ما دخل له من المنصة"
                    : "المبلغ الواجب تحويله عن هذا الشهر"
                }
              />
              <PayoutStat
                icon={<ReceiptText size={16} strokeWidth={1.8} />}
                label="إيراد المبيعات"
                value={<SaudiRiyalAmount amount={data.summary.revenue} />}
                hint={`${formatArNumber(data.summary.sales)} عملية شراء`}
              />
              <PayoutStat
                icon={<Landmark size={16} strokeWidth={1.8} />}
                label="حصة المنصة"
                value={<SaudiRiyalAmount amount={data.summary.platformShare} />}
              />
              <PayoutStat
                icon={
                  data.summary.refundedCount ? (
                    <RotateCcw size={16} strokeWidth={1.8} />
                  ) : (
                    <BadgePercent size={16} strokeWidth={1.8} />
                  )
                }
                label={data.summary.refundedCount ? "مستردّ في الفترة" : "الخصومات الممنوحة"}
                value={
                  <SaudiRiyalAmount
                    amount={
                      data.summary.refundedCount
                        ? data.summary.refundedAmount
                        : data.summary.discounts
                    }
                  />
                }
                hint={
                  data.summary.refundedCount ? (
                    <>
                      {formatArNumber(data.summary.refundedCount)} عملية، حصة
                      المرشد منها{" "}
                      <SaudiRiyalAmount amount={data.summary.refundedShare} />
                    </>
                  ) : (
                    "كوبونات وخصم الطالب الجامعي"
                  )
                }
              />
            </div>

            {data.summary.refundedCount ? (
              <p className="payouts-note">
                <Info size={16} aria-hidden />
                <span>
                  العمليات المستردّة مُعلَّمة في السجلّ بالأحمر ولا تدخل
                  المستحق. إن كانت حصتها قد حُوّلت للمرشد فتُخصم يدوياً من
                  تحويله القادم.
                </span>
              </p>
            ) : null}

            {data.courses.length ? (
              <section className="payouts-section">
                <div className="payouts-section__head">
                  <h2 className="payouts-section__title">حسب المعسكر</h2>
                </div>
                <Table
                  rowKey={(row) => row.courseId ?? row.title}
                  columns={[
                    { key: "t", header: "المعسكر", render: (row) => row.title },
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
                      header: "حصة المرشد",
                      render: (row) => (
                        <span className="payouts-amount--strong">
                          <SaudiRiyalAmount amount={row.share} />
                        </span>
                      ),
                    },
                  ]}
                  rows={data.courses}
                />
              </section>
            ) : null}

            <section className="payouts-section">
              <div className="payouts-section__head">
                <h2 className="payouts-section__title">المشترون — {periodLabel}</h2>
                <span className="payouts-section__meta">
                  {formatArNumber(data.total)} عملية · الأحدث أولاً · بتوقيت الرياض
                </span>
              </div>
              <Table
                rowKey={(row) => row.id}
                className="payouts-sales"
                columns={[
                  {
                    key: "w",
                    header: "التاريخ والوقت",
                    render: (row) => (
                      <div className="payouts-when">
                        <span>{riyadhDate(row.paidAt)}</span>
                        <small>{riyadhTime(row.paidAt)}</small>
                      </div>
                    ),
                  },
                  {
                    key: "s",
                    header: "المشتري",
                    render: (row) => (
                      <div className="payouts-person">
                        <strong>{row.studentName}</strong>
                        <small>{row.studentEmail}</small>
                      </div>
                    ),
                  },
                  { key: "c", header: "المعسكر", render: (row) => <SaleProduct row={row} /> },
                  {
                    key: "a",
                    header: "المدفوع",
                    render: (row) => (
                      <div className="payouts-person">
                        <SaudiRiyalAmount amount={row.amount} />
                        {row.discount > 0 && row.listPrice !== null ? (
                          <span className="payouts-struck">
                            <SaudiRiyalAmount amount={row.listPrice} />
                          </span>
                        ) : null}
                        {row.couponCode ? (
                          <span className="payouts-muted" dir="ltr">
                            {row.couponCode}
                          </span>
                        ) : null}
                      </div>
                    ),
                  },
                  {
                    key: "h",
                    header: "حصة المرشد",
                    render: (row) => (
                      <div className="payouts-person">
                        <span className={row.status === "PAID" ? "payouts-amount--strong" : "payouts-struck"}>
                          <SaudiRiyalAmount amount={row.share} />
                        </span>
                        {row.sharePct !== null ? (
                          <span className="payouts-muted">
                            {formatArNumber(row.sharePct)}٪
                          </span>
                        ) : null}
                      </div>
                    ),
                  },
                  {
                    key: "p",
                    header: "الدفع",
                    render: (row) => (
                      <div className="payouts-person">
                        <span>{PROVIDER_LABELS[row.provider] ?? row.provider}</span>
                        {row.status === "REFUNDED" ? (
                          <Badge tone="error">
                            مستردّة
                            {row.refundedAt ? ` ${riyadhShortDate(row.refundedAt)}` : ""}
                          </Badge>
                        ) : (
                          <Badge tone="success">مدفوعة</Badge>
                        )}
                      </div>
                    ),
                  },
                ]}
                rows={data.rows}
              />
              {/* الجوال: بطاقة لكل عملية بدل جدول من سبعة أعمدة يُعصر حتى يتكسّر البريد. */}
              <ul className="payouts-sale-cards">
                {data.rows.map((row) => (
                  <li
                    key={row.id}
                    className={`payouts-sale-card ${row.status === "REFUNDED" ? "payouts-sale-card--refunded" : ""}`.trim()}
                  >
                    <div className="payouts-sale-card__top">
                      <div className="payouts-person">
                        <strong>{row.studentName}</strong>
                        <small>{row.studentEmail}</small>
                      </div>
                      {row.status === "REFUNDED" ? (
                        <Badge tone="error">مستردّة</Badge>
                      ) : (
                        <Badge tone="success">مدفوعة</Badge>
                      )}
                    </div>
                    <SaleProduct row={row} />
                    <dl className="payouts-sale-card__facts">
                      <div>
                        <dt>التاريخ</dt>
                        <dd>
                          {riyadhShortDate(row.paidAt)} · {riyadhTime(row.paidAt)}
                        </dd>
                      </div>
                      <div>
                        <dt>المدفوع</dt>
                        <dd>
                          <SaudiRiyalAmount amount={row.amount} />
                          {row.couponCode ? (
                            <span className="payouts-muted" dir="ltr">
                              {" "}
                              {row.couponCode}
                            </span>
                          ) : null}
                        </dd>
                      </div>
                      <div>
                        <dt>حصة المرشد</dt>
                        <dd className={row.status === "PAID" ? "payouts-amount--strong" : "payouts-struck"}>
                          <SaudiRiyalAmount amount={row.share} />
                        </dd>
                      </div>
                      <div>
                        <dt>الدفع</dt>
                        <dd>{PROVIDER_LABELS[row.provider] ?? row.provider}</dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>
              {!data.rows.length ? (
                <AdminEmpty text="لا مبيعات لهذا المرشد في هذه الفترة." />
              ) : null}
              {data.totalPages > 1 ? (
                <div className="payouts-pager">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={page <= 1}
                    onClick={() => setPage((value) => Math.max(1, value - 1))}
                  >
                    السابق
                  </Button>
                  <span className="payouts-muted">
                    صفحة {formatArNumber(data.page)} من {formatArNumber(data.totalPages)}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={page >= data.totalPages}
                    onClick={() => setPage((value) => value + 1)}
                  >
                    التالي
                  </Button>
                </div>
              ) : null}
            </section>
          </>
        )}
      </DashboardResourceState>

      <section className="payouts-section">
        <div className="payouts-section__head">
          <h2 className="payouts-section__title">سجلّ الأشهر</h2>
          <span className="payouts-section__meta">
            إجمالي دخله من المنصة{" "}
            <SaudiRiyalAmount amount={history.data.totals.share} /> من{" "}
            {formatArNumber(history.data.totals.sales)} عملية · اضغط شهراً لعرضه
          </span>
        </div>
        <DashboardResourceState state={history} emptyTitle="لا مبيعات" onRetry={history.retry}>
          {(value) =>
            value.months.length ? (
              <div className="payouts-bars">
                {value.months.map((row) => (
                  <button
                    key={row.month}
                    type="button"
                    className="payouts-bar"
                    aria-pressed={period === row.month}
                    onClick={() => choose(row.month)}
                  >
                    <span className="payouts-bar__label">{monthLabel(row.month)}</span>
                    <span className="payouts-bar__track" aria-hidden>
                      <span
                        className="payouts-bar__fill"
                        style={{ width: `${maxShare ? (row.share / maxShare) * 100 : 0}%` }}
                      />
                    </span>
                    <span className="payouts-bar__value">
                      <SaudiRiyalAmount amount={row.share} /> ·{" "}
                      {formatArNumber(row.sales)} عملية
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <AdminEmpty text="لا مبيعات لهذا المرشد بعد." />
            )
          }
        </DashboardResourceState>
      </section>
    </Container>
  );
}

export default MentorPayoutDetail;
