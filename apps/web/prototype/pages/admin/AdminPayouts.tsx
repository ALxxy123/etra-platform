import { useState } from "react";
import { Badge } from "../../components/Badge/Badge";
import { Button } from "../../components/Button/Button";
import { Container } from "../../components/Container/Container";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { Table } from "../../components/Table/Table";
import { backendErrorMessage, backendPatch } from "../../lib/backendClient";
import { datedFileName, downloadCsv } from "../../lib/csv";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import { AdminEmpty } from "./shared";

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
