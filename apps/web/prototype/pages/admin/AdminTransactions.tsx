import { useState } from "react";
import { Badge } from "../../components/Badge/Badge";
import { Button } from "../../components/Button/Button";
import { Container } from "../../components/Container/Container";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { Table } from "../../components/Table/Table";
import { RefundDialog } from "../adminRefundDialog";
import { backendErrorMessage, backendPost } from "../../lib/backendClient";
import { datedFileName, downloadCsv } from "../../lib/csv";
import { formatArNumber } from "../../lib/formatAr";
import { formatBootcampDateTime } from "../../lib/bootcamps";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import { AdminEmpty, statusLabel } from "./shared";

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

const EMPTY_PAYMENTS: AdminPayment[] = [];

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
