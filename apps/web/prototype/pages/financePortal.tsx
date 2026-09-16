import { RefundDialog } from "./adminRefundDialog";
import { backendPost, backendErrorMessage } from "../lib/backendClient";
import { useMemo, useState } from "react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { SelectField } from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { Table } from "../components/Table/Table";
import { formatArCurrency, formatArNumber } from "../lib/formatAr";
import { paymentsToCsv, type FinancePaymentRow } from "../lib/financeCsv";
import { useBackendResource } from "../lib/useBackendResource";

// ─────────────────────────────── الأشكال ───────────────────────────────
// كل حقل هنا يردّه الخادم فعلاً (`listPageForAdmin` و`adminSummary`).
// لا تُضف حقلاً لا يعرفه الباكند — عمودٌ يُملأ بالتخمين تقريرٌ كاذب.

type AdminPayment = {
  id: string;
  amount: string | number;
  currency: string;
  status: string;
  provider: string;
  type: string;
  paidAt: string | null;
  createdAt: string;
  offlineReference: string | null;
  offlineTransferredAt: string | null;
  user: { fullName: string; email: string } | null;
  course: { title: string } | null;
  subscription: { plan: string; status: string } | null;
};

type PaymentsPage = {
  items: AdminPayment[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

type PaymentsSummary = {
  todayRevenue: string | number;
  monthRevenue: string | number;
  yearRevenue: string | number;
  totalRevenue: string | number;
  paidCount: number;
  pendingCount: number;
  failedCount: number;
};

const EMPTY_PAGE: PaymentsPage = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 50,
  totalPages: 0,
};

const EMPTY_SUMMARY: PaymentsSummary = {
  todayRevenue: 0,
  monthRevenue: 0,
  yearRevenue: 0,
  totalRevenue: 0,
  paidCount: 0,
  pendingCount: 0,
  failedCount: 0,
};

const STATUS_LABELS: Record<string, string> = {
  PENDING: "معلّقة",
  PAID: "مدفوعة",
  FAILED: "فاشلة",
  REFUNDED: "مستردّة",
};

const PROVIDER_LABELS: Record<string, string> = {
  MOYASAR: "مويسر",
  STREAMPAY: "StreamPay",
  TABBY: "تابي (تقسيط)",
  MOCK: "تجريبية",
  OFFLINE: "تحويل بنكي",
};

function statusTone(status: string): "success" | "warning" | "error" | "gray" {
  if (status === "PAID") return "success";
  if (status === "PENDING") return "warning";
  if (status === "FAILED") return "error";
  return "gray";
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("ar-SA", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(date);
}

/**
 * التنزيل يُبنى من `Blob` لا من `data:` URI: ملفّ CSV كبير في `data:` يتجاوز
 * حدّ طول العنوان في بعض المتصفّحات فيفشل التنزيل صامتاً.
 */
function downloadCsv(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function toCsvRows(payments: AdminPayment[]): FinancePaymentRow[] {
  return payments.map((payment) => ({
    id: payment.id,
    studentName: payment.user?.fullName ?? "—",
    courseTitle:
      payment.course?.title ??
      (payment.subscription ? `اشتراك ${payment.subscription.plan}` : "—"),
    amount: Number(payment.amount),
    currency: payment.currency,
    status: STATUS_LABELS[payment.status] ?? payment.status,
    provider: PROVIDER_LABELS[payment.provider] ?? payment.provider,
    reference: payment.offlineReference,
    paidAt: payment.paidAt,
  }));
}

export function FinancePortalPage() {
  const [refundTarget, setRefundTarget] = useState<string | null>(null);
  const [refunding, setRefunding] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [providerFilter, setProviderFilter] = useState("ALL");

  const summary = useBackendResource<PaymentsSummary>({
    path: "/payments/admin/summary",
    initial: EMPTY_SUMMARY,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل ملخّص المدفوعات.",
  });

  const payments = useBackendResource<PaymentsPage>({
    path: `/payments/admin/page?page=${page}&pageSize=50`,
    initial: EMPTY_PAGE,
    isEmpty: (value) => value.items.length === 0,
    errorMessage: "تعذّر تحميل المدفوعات.",
  });

  async function refund(input: {
    reason: string;
    note?: string;
    override: boolean;
    reverseReference?: string;
  }) {
    if (!refundTarget || refunding) return;
    setRefunding(true);
    setRefundError(null);
    try {
      await backendPost(`/payments/admin/${refundTarget}/refund`, input);
      setRefundTarget(null);
      payments.retry();
      summary.retry();
    } catch (error) {
      setRefundError(backendErrorMessage(error, "تعذّر الاسترداد."));
    } finally {
      setRefunding(false);
    }
  }

  /**
   * الفلترة في المتصفّح على الصفحة المعروضة وحدها — والعنوان يقول ذلك صراحةً.
   * الخادم لا يقبل فلاتر على هذا المسار، وادّعاء فلترةٍ شاملة كان سيجعل
   * المحاسب يظنّ أن الصفحة تعرض كل ما يطابق الفلتر وهي لا تعرضه.
   */
  const visible = useMemo(() => {
    return payments.data.items.filter((payment) => {
      if (statusFilter !== "ALL" && payment.status !== statusFilter)
        return false;
      if (providerFilter !== "ALL" && payment.provider !== providerFilter)
        return false;
      return true;
    });
  }, [payments.data.items, statusFilter, providerFilter]);

  return (
    <Container>
      <PageHeader
        title="لوحة المالية"
        subtitle="مراقبة المدفوعات والإيرادات وتصديرها للمحاسبة."
        actions={
          <Button
            variant="secondary"
            onClick={() =>
              downloadCsv(
                `etra-payments-page-${page}.csv`,
                paymentsToCsv(toCsvRows(visible)),
              )
            }
            disabled={visible.length === 0}
          >
            تصدير الصفحة الحالية CSV
          </Button>
        }
      />

      <DashboardResourceState
        state={summary}
        emptyTitle="لا يوجد ملخص"
        emptyDescription=""
        onRetry={summary.retry}
      >
        {() => (
          <div className="admin-stat-grid">
            <Card>
              <p className="etra-caption">إيراد اليوم</p>
              <p className="etra-h3">
                {formatArCurrency(Number(summary.data.todayRevenue))}
              </p>
            </Card>
            <Card>
              <p className="etra-caption">إيراد الشهر</p>
              <p className="etra-h3">
                {formatArCurrency(Number(summary.data.monthRevenue))}
              </p>
            </Card>
            <Card>
              <p className="etra-caption">إيراد السنة</p>
              <p className="etra-h3">
                {formatArCurrency(Number(summary.data.yearRevenue))}
              </p>
            </Card>
            <Card>
              <p className="etra-caption">الإجمالي</p>
              <p className="etra-h3">
                {formatArCurrency(Number(summary.data.totalRevenue))}
              </p>
            </Card>
            <Card>
              <p className="etra-caption">عمليات معلّقة</p>
              <p className="etra-h3">
                {formatArNumber(summary.data.pendingCount)}
              </p>
            </Card>
            <Card>
              <p className="etra-caption">عمليات فاشلة</p>
              <p className="etra-h3">
                {formatArNumber(summary.data.failedCount)}
              </p>
            </Card>
          </div>
        )}
      </DashboardResourceState>

      <Card>
        <div className="admin-filter-row">
          <SelectField
            label="الحالة"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="ALL">كل الحالات</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="المزوّد"
            value={providerFilter}
            onChange={(event) => setProviderFilter(event.target.value)}
          >
            <option value="ALL">كل المزوّدين</option>
            {Object.entries(PROVIDER_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
        </div>
        <p className="etra-caption">
          الفلترة تعمل على الصفحة المعروضة ({formatArNumber(visible.length)} من{" "}
          {formatArNumber(payments.data.items.length)}). الإجمالي في القاعدة:{" "}
          {formatArNumber(payments.data.total)}.
        </p>
      </Card>

      <DashboardResourceState
        state={payments}
        emptyTitle="لا مدفوعات بعد"
        emptyDescription="ستظهر هنا كل عمليات الدفع فور وقوعها."
        onRetry={payments.retry}
      >
        {(data) => (
          <>
            <Table
              rows={visible}
              rowKey={(row) => row.id}
              columns={[
                {
                  key: "refund",
                  header: "إجراء",
                  render: (row) =>
                    row.status === "PAID" ? (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setRefundError(null);
                          setRefundTarget(row.id);
                        }}
                      >
                        استرداد
                      </Button>
                    ) : (
                      "—"
                    ),
                },
                {
                  key: "student",
                  header: "الطالب",
                  render: (row) => row.user?.fullName ?? "—",
                },
                {
                  key: "item",
                  header: "المعسكر / الاشتراك",
                  render: (row) =>
                    row.course?.title ??
                    (row.subscription
                      ? `اشتراك ${row.subscription.plan}`
                      : "—"),
                },
                {
                  key: "amount",
                  header: "المبلغ",
                  render: (row) => formatArCurrency(Number(row.amount)),
                },
                {
                  key: "status",
                  header: "الحالة",
                  render: (row) => (
                    <Badge tone={statusTone(row.status)}>
                      {STATUS_LABELS[row.status] ?? row.status}
                    </Badge>
                  ),
                },
                {
                  key: "provider",
                  header: "المزوّد",
                  render: (row) =>
                    PROVIDER_LABELS[row.provider] ?? row.provider,
                },
                {
                  key: "reference",
                  header: "رقم المرجع",
                  render: (row) => row.offlineReference ?? "—",
                },
                {
                  key: "paidAt",
                  header: "تاريخ الدفع",
                  render: (row) => formatDate(row.paidAt),
                },
              ]}
            />

            <div className="admin-pager">
              <Button
                variant="secondary"
                disabled={data.page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                السابق
              </Button>
              <span className="etra-caption">
                صفحة {formatArNumber(data.page)} من{" "}
                {formatArNumber(Math.max(1, data.totalPages))}
              </span>
              <Button
                variant="secondary"
                disabled={data.page >= data.totalPages}
                onClick={() => setPage((current) => current + 1)}
              >
                التالي
              </Button>
            </div>
          </>
        )}
      </DashboardResourceState>
      {refundTarget ? (
        <RefundDialog
          paymentId={refundTarget}
          allowOverride={false}
          submitting={refunding}
          error={refundError}
          onClose={() => setRefundTarget(null)}
          onConfirm={(input) => void refund(input)}
        />
      ) : null}
    </Container>
  );
}

export default FinancePortalPage;
