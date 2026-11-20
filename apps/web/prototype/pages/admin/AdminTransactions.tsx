import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Badge } from "../../components/Badge/Badge";
import { Button } from "../../components/Button/Button";
import { Container } from "../../components/Container/Container";
import { InputField, SelectField } from "../../components/InputField/InputField";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { SaudiRiyalAmount } from "../../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { Table } from "../../components/Table/Table";
import { RefundDialog } from "../adminRefundDialog";
import { backendErrorMessage, backendPost } from "../../lib/backendClient";
import { datedFileName, downloadCsv } from "../../lib/csv";
import { formatArNumber } from "../../lib/formatAr";
import { formatBootcampDateTime } from "../../lib/bootcamps";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import "./admin-transactions.css";
import { PaymentDetailDialog } from "./PaymentDetailDialog";
import {
  attemptCounts,
  completionRate,
  CSV_HEADER,
  csvRow,
  EMPTY_ADMIN_PAYMENTS_PAGE,
  EMPTY_FILTERS,
  normalizePaymentsPage,
  paymentsQuery,
  productTitle,
  isGiftTransaction,
  PROVIDER_LABELS,
  providerLabel,
  statusView,
  toNumber,
  type AdminPaymentFilters,
  type AdminPaymentRow,
  type AdminPaymentsPage,
  type PaymentStatus,
} from "./transactionsModel";

const STATUS_TABS: Array<{ value: PaymentStatus | "ALL"; label: string }> = [
  { value: "ALL", label: "الكل" },
  { value: "PAID", label: "مدفوعة" },
  { value: "PENDING", label: "لم تكتمل" },
  { value: "FAILED", label: "فشلت" },
  { value: "REFUNDED", label: "مستردّة" },
];

/**
 * سجلّ المعاملات.
 *
 * كان جدولاً من خمسين صفاً بلا فلترة ولا تفصيل، وكل ما لم يُدفع يظهر «معلّق»
 * بالشكل نفسه — فلم يكن ممكناً أن يُرى من الشاشة أن عملاء يبدؤون الدفع ولا
 * يُكملونه (2026-09-28). الآن: فلترة على السجلّ كلّه في الخادم، وأرقام
 * الفترة المعروضة ونسبة إتمام الدفع، وتمييز «قيد الدفع» عن «لم تكتمل»،
 * وعلامة للمحاولات المكرّرة، وتفاصيل كل معاملة بتشخيصها.
 */
export function AdminTransactions() {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<AdminPaymentFilters>(EMPTY_FILTERS);
  const [search, setSearch] = useState("");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refundNotice, setRefundNotice] = useState<string | null>(null);
  const [refundTarget, setRefundTarget] = useState<string | null>(null);

  // البحث يُرسَل بعد توقّف الكتابة، لا مع كل حرف.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((current) =>
        current.q === search.trim() ? current : { ...current, q: search.trim() },
      );
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  const paymentsResource = useBackendResource<AdminPaymentsPage>({
    path: paymentsQuery(page, filters),
    initial: EMPTY_ADMIN_PAYMENTS_PAGE,
    isEmpty: () => false,
    select: normalizePaymentsPage,
    errorMessage: "تعذّر تحميل المعاملات",
  });

  /*
   * آخر صفحة ناجحة تبقى معروضة أثناء تحميل التالية: تبديل الفلتر كان يمسح
   * الجدول والفلاتر معاً ويعيد رسمهما — وميضٌ يُفقد المشرف موضعه.
   */
  const lastGood = useRef<AdminPaymentsPage>(EMPTY_ADMIN_PAYMENTS_PAGE);
  if (paymentsResource.status === "success") lastGood.current = paymentsResource.data;
  const data =
    paymentsResource.status === "success" ? paymentsResource.data : lastGood.current;
  const loading = paymentsResource.status === "loading";

  const payments = data.items;
  const counts = data.stats.counts;
  const amounts = data.stats.amounts;
  const allCount = counts.PAID + counts.PENDING + counts.FAILED + counts.REFUNDED;
  const rate = completionRate(counts);
  const attempts = useMemo(() => attemptCounts(payments), [payments]);
  const filtered =
    filters.status !== "ALL" ||
    filters.provider !== "ALL" ||
    Boolean(filters.giftOnly) ||
    Boolean(filters.q) ||
    Boolean(filters.from) ||
    Boolean(filters.to);

  function update(patch: Partial<AdminPaymentFilters>) {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
  }

  /**
   * استرداد بطلب من الإدارة. التأكيد نافذة تعرض ما استهلكه الطالب بدل
   * `window.confirm`: القرار يُتّخذ على قدر ما شاهده، وسطرٌ واحد لا يحمل ذلك.
   */
  async function refund(
    paymentId: string,
    input: { reason: string; note?: string; override: boolean; reverseReference?: string },
  ) {
    setBusyId(paymentId);
    setError(null);
    setRefundNotice(null);
    try {
      const result = await backendPost<{ status: string }>(`/payments/admin/${paymentId}/refund`, input);
      if (result.status === 'REFUND_PENDING') setRefundNotice('أُرسل طلب الاسترداد ولم يتأكد رجوع المال بعد. الخدمة معلّقة، وستُحدّث الحالة بعد تأكيد البوابة. لا ترسل طلباً جديداً من لوحة البوابة.');
      setRefundTarget(null);
      paymentsResource.retry();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر تنفيذ الاسترداد."));
    } finally {
      setBusyId(null);
    }
  }

  function exportCsv() {
    downloadCsv(
      datedFileName(`etra-transactions-page-${page}`),
      CSV_HEADER,
      payments.map(csvRow),
    );
  }

  const now = Date.now();
  const actions = {
    busyId,
    onDetail: (id: string) => setDetailId(id),
    onRefund: (id: string) => {
      setError(null);
      setRefundTarget(id);
    },
  };

  return (
    <Container>
      <PageHeader
        title="المعاملات"
        subtitle="كل عمليات الدفع وحالتها، مع سبب كل حالة وتفاصيل العميل."
        actions={
          <div className="txn-header-actions">
            <Button variant="secondary" onClick={paymentsResource.retry} disabled={loading}>
              {loading ? "جارٍ التحديث…" : "تحديث"}
            </Button>
            <Button variant="secondary" disabled={!payments.length} onClick={exportCsv}>
              تصدير الصفحة CSV
            </Button>
          </div>
        }
      />

      <section className="txn-kpis" aria-label="أرقام الفترة المعروضة">
        <Kpi
          label="المُحصَّل"
          value={<SaudiRiyalAmount amount={amounts.PAID} fractionDigits={0} />}
          note={`${formatArNumber(counts.PAID)} عملية مدفوعة`}
          tone="success"
        />
        <Kpi
          label="نسبة إتمام الدفع"
          value={rate === null ? "—" : `${formatArNumber(rate)}٪`}
          note={`من ${formatArNumber(allCount)} عملية بدأت`}
          tone={rate !== null && rate < 50 ? "warning" : "brand"}
        />
        <Kpi
          label="لم تكتمل"
          value={formatArNumber(counts.PENDING)}
          note={
            <>
              بقيمة <SaudiRiyalAmount amount={amounts.PENDING} fractionDigits={0} />
            </>
          }
          tone={counts.PENDING ? "warning" : "brand"}
        />
        <Kpi
          label="فشلت / مستردّة"
          value={`${formatArNumber(counts.FAILED)} / ${formatArNumber(counts.REFUNDED)}`}
          note={
            <>
              المسترد <SaudiRiyalAmount amount={amounts.REFUNDED} fractionDigits={0} />
            </>
          }
          tone={counts.FAILED ? "error" : "brand"}
        />
      </section>

      <section className="txn-filters" aria-label="فلترة المعاملات">
        <div className="txn-tabs" role="tablist" aria-label="الحالة">
          {STATUS_TABS.map((tab) => {
            const count = tab.value === "ALL" ? allCount : counts[tab.value];
            const selected = filters.status === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={selected}
                className={selected ? "txn-tab txn-tab--active" : "txn-tab"}
                onClick={() => update({ status: tab.value })}
              >
                {tab.label}
                <span className="txn-tab__count">{formatArNumber(count)}</span>
              </button>
            );
          })}
        </div>

        <div className="txn-filter-row">
          <InputField
            className="txn-filter-row__search"
            label="بحث"
            type="search"
            placeholder="العميل، بريد المستلم، المنتج، الفاتورة…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <SelectField
            label="الوسيلة"
            value={filters.provider}
            onChange={(event) => update({ provider: event.target.value })}
          >
            <option value="ALL">كل الوسائل</option>
            {Object.entries(PROVIDER_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="نوع العملية"
            value={filters.giftOnly ? "GIFT" : "ALL"}
            onChange={(event) => update({ giftOnly: event.target.value === "GIFT" })}
          >
            <option value="ALL">كل العمليات</option>
            <option value="GIFT">الإهداءات</option>
          </SelectField>
          <InputField
            label="من"
            type="date"
            value={filters.from}
            max={filters.to || undefined}
            onChange={(event) => update({ from: event.target.value })}
          />
          <InputField
            label="إلى"
            type="date"
            value={filters.to}
            min={filters.from || undefined}
            onChange={(event) => update({ to: event.target.value })}
          />
          {filtered ? (
            <Button
              variant="secondary"
              className="txn-filter-row__reset"
              onClick={() => {
                setSearch("");
                setFilters(EMPTY_FILTERS);
                setPage(1);
              }}
            >
              مسح الفلاتر
            </Button>
          ) : null}
        </div>
      </section>

      {paymentsResource.status === "error" ||
      paymentsResource.status === "unauthorized" ||
      paymentsResource.status === "forbidden" ? (
        <div className="admin-notice admin-notice--error" role="alert">
          {paymentsResource.error ?? "تعذّر تحميل المعاملات"}{" "}
          <button type="button" className="txn-link-button" onClick={paymentsResource.retry}>
            أعد المحاولة
          </button>
        </div>
      ) : null}

      <div className={loading ? "txn-table txn-table--loading" : "txn-table"} aria-busy={loading}>
        <Table
          rowKey={(row) => row.id}
          rows={payments}
          columns={[
            {
              key: "at",
              header: "التاريخ",
              render: (row) => (
                <>
                  <span className="txn-nowrap">{formatBootcampDateTime(row.createdAt) || "—"}</span>
                  <code className="admin-table__sub admin-table__code" title={row.id}>
                    {row.id.slice(0, 8)}
                  </code>
                </>
              ),
            },
            {
              key: "customer",
              header: "العميل",
              render: (row) => (
                <>
                  <span className="txn-strong">{row.user?.fullName ?? "مستخدم"}</span>
                  {row.user?.email ? (
                    <span className="admin-table__sub txn-ltr">{row.user.email}</span>
                  ) : null}
                </>
              ),
            },
            {
              key: "product",
              header: "المنتج",
              render: (row) => (
                <>
                  <TransactionProduct row={row} />
                  <span className="admin-table__sub">{providerLabel(row.provider)}</span>
                </>
              ),
            },
            {
              key: "amount",
              header: "المبلغ",
              render: (row) => <AmountCell row={row} />,
            },
            {
              key: "status",
              header: "الحالة",
              render: (row) => (
                <StatusCell row={row} now={now} tries={attempts.get(row.id) ?? 1} />
              ),
            },
            {
              key: "act",
              header: "إجراء",
              render: (row) => <RowActions row={row} {...actions} />,
            },
          ]}
        />
        {/*
         * على الجوال بطاقة لكل معاملة بدل جدول من ستة أعمدة يتمرّر أفقياً:
         * كان المشرف يرى التاريخ والاسم ويضطرّ للتمرير ليعرف المبلغ والحالة.
         * المحتوى نفسه من المكوّنات نفسها — لا نسخة ثانية تتباعد.
         */}
        <ul className="txn-cards" aria-label="المعاملات">
          {payments.map((row) => (
            <li key={row.id} className="txn-card">
              <div className="txn-card__top">
                <div className="txn-card__who">
                  <span className="txn-strong">{row.user?.fullName ?? "مستخدم"}</span>
                  {row.user?.email ? (
                    <span className="admin-table__sub txn-ltr">{row.user.email}</span>
                  ) : null}
                </div>
                <StatusCell row={row} now={now} tries={attempts.get(row.id) ?? 1} />
              </div>
              <p className="txn-card__product"><TransactionProduct row={row} /></p>
              <p className="txn-card__meta">
                {formatBootcampDateTime(row.createdAt) || "—"} · {providerLabel(row.provider)}
              </p>
              <div className="txn-card__bottom">
                <div>
                  <AmountCell row={row} />
                </div>
                <RowActions row={row} {...actions} />
              </div>
            </li>
          ))}
        </ul>
        {!payments.length && !loading ? (
          <p className="admin-empty-line">
            {filtered ? "لا معاملات تطابق هذه الفلاتر." : "لا توجد معاملات مسجّلة بعد."}
          </p>
        ) : null}
      </div>

      {/*
       * خطأ الاسترداد يُعرض داخل النافذة ما دامت مفتوحة — عرضه خلفها في الصفحة
       * يعني رسالة لا يراها من تسبّب فيها.
       */}
      {refundNotice ? <p className="admin-notice" role="status">{refundNotice}</p> : null}
      {error && !refundTarget ? (
        <p className="admin-error-line" role="alert">
          {error}
        </p>
      ) : null}

      <nav aria-label="صفحات المعاملات" className="txn-pager">
        <Button
          variant="secondary"
          disabled={page <= 1 || loading}
          onClick={() => setPage((value) => value - 1)}
        >
          السابق
        </Button>
        <span role="status">
          الصفحة {formatArNumber(page)} من {formatArNumber(Math.max(1, data.totalPages))} —{" "}
          {formatArNumber(data.total)} معاملة
        </span>
        <Button
          variant="secondary"
          disabled={page >= data.totalPages || loading}
          onClick={() => setPage((value) => value + 1)}
        >
          التالي
        </Button>
      </nav>

      {detailId ? (
        <PaymentDetailDialog
          paymentId={detailId}
          onClose={() => setDetailId(null)}
          onRefund={(id) => {
            setDetailId(null);
            setError(null);
            setRefundTarget(id);
          }}
        />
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
    </Container>
  );
}

function TransactionProduct({ row }: { row: AdminPaymentRow }) {
  return (
    <span className="txn-product">
      <span>{productTitle(row)}</span>
      {isGiftTransaction(row) ? <Badge tone="info">إهداء</Badge> : null}
    </span>
  );
}

function AmountCell({ row }: { row: AdminPaymentRow }) {
  const original = toNumber(row.originalAmount);
  const net = toNumber(row.amount);
  return (
    <>
      <SaudiRiyalAmount amount={net} fractionDigits={2} />
      {original > net ? (
        <span className="admin-table__sub">
          <SaudiRiyalAmount amount={original} fractionDigits={2} struck />
          {row.coupon ? (
            <>
              {" "}
              <code className="admin-table__code">{row.coupon.code}</code>
            </>
          ) : null}
        </span>
      ) : null}
    </>
  );
}

function StatusCell({
  row,
  now,
  tries,
}: {
  row: AdminPaymentRow;
  now: number;
  tries: number;
}) {
  const view = statusView(row, now);
  return (
    <span className="txn-status">
      <Badge tone={view.tone}>{view.label}</Badge>
      {row.status !== "PAID" && tries > 1 ? (
        <span className="admin-table__sub txn-warn">{attemptsText(tries)}</span>
      ) : null}
      {row.status === "PAID" && row.settlementPending ? (
        <span className="admin-table__sub txn-warn">التسوية تُعاد</span>
      ) : null}
    </span>
  );
}

/** العدد العربي كما يُقرأ: «محاولتان» لا «٢ محاولات». */
function attemptsText(count: number): string {
  if (count === 2) return "محاولتان لنفس المنتج";
  if (count <= 10) return `${formatArNumber(count)} محاولات لنفس المنتج`;
  return `${formatArNumber(count)} محاولة لنفس المنتج`;
}

function RowActions({
  row,
  busyId,
  onDetail,
  onRefund,
}: {
  row: AdminPaymentRow;
  busyId: string | null;
  onDetail: (id: string) => void;
  onRefund: (id: string) => void;
}) {
  return (
    <div className="admin-table__actions">
      <Button variant="secondary" onClick={() => onDetail(row.id)}>
        التفاصيل
      </Button>
      {/* الاسترداد للمدفوعة وحدها: البوابة ترفض غيرها. */}
      {row.status === "PAID" ? (
        <Button
          variant="secondary"
          disabled={busyId !== null}
          onClick={() => onRefund(row.id)}
        >
          {busyId === row.id ? "جارٍ…" : "استرداد"}
        </Button>
      ) : null}
    </div>
  );
}

function Kpi({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: ReactNode;
  note: ReactNode;
  tone: "success" | "warning" | "error" | "brand";
}) {
  return (
    <article className={`txn-kpi txn-kpi--${tone}`}>
      <p className="txn-kpi__label">{label}</p>
      <p className="txn-kpi__value">{value}</p>
      <p className="txn-kpi__note">{note}</p>
    </article>
  );
}
