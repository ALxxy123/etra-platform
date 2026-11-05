import { useState } from "react";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { backendErrorMessage, backendPatch } from "../lib/backendClient";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import "./admin-tables.css";
import { confirmDialog } from '../components/ConfirmDialog/ConfirmDialog';

/**
 * اعتماد إحالات السفراء.
 *
 * كان `PATCH /ambassadors/admin/referrals/:id/approve` و`/cancel` موجودين
 * **وغير قابلين للوصول**: لا شاشة تعرض معرّف إحالة، ولا نقطة تسرد الإحالات
 * للأدمن. إجراءان لا سبيل لاستدعائهما.
 *
 * والاعتماد بوّابة مالية: العمولة لا تُصرف إلا على ما اعتمده الأدمن، فإحالة
 * عالقة في «معلَّقة» تعني سفيراً لا يُدفع له.
 */

type AdminReferral = {
  id: string;
  status: string;
  commissionAmount: string | number | null;
  createdAt: string;
  ambassador: {
    id: string;
    code: string;
    user: { fullName: string | null; email: string | null } | null;
  } | null;
  subscription: {
    plan: string | null;
    status: string | null;
    user: { fullName: string | null; email: string | null } | null;
  } | null;
};

const NO_ROWS: AdminReferral[] = [];
const noRows = (rows: AdminReferral[]) => rows.length === 0;

const STATUS: Record<
  string,
  { text: string; tone: "ok" | "danger" | "pending" | "muted" }
> = {
  PENDING: { text: "معلَّقة", tone: "pending" },
  APPROVED: { text: "معتمدة", tone: "ok" },
  PAID: { text: "مدفوعة", tone: "ok" },
  CANCELLED: { text: "ملغاة", tone: "danger" },
};

function createdOn(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ar-SA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Riyadh",
    calendar: "gregory",
    numberingSystem: "arab",
  }).format(date);
}

export function AdminReferrals() {
  const referrals = useBackendResource<AdminReferral[]>({
    path: "/ambassadors/admin/referrals",
    initial: NO_ROWS,
    isEmpty: noRows,
    errorMessage: "تعذّر تحميل الإحالات.",
  });
  const [pendingOnly, setPendingOnly] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  async function decide(row: AdminReferral, action: "approve" | "cancel") {
    if (action === "cancel") {
      // الإلغاء يمنع عمولة سفير: يستحقّ تأكيداً يذكر اسمه.
      const ok = (await confirmDialog(
        `إلغاء إحالة ${row.ambassador?.user?.fullName ?? row.ambassador?.code ?? "—"}؟\n` +
          "لن تُحتسب عمولتها.",
      ));
      if (!ok) return;
    }

    setBusyId(row.id);
    setNotice(null);
    try {
      await backendPatch(
        `/ambassadors/admin/referrals/${row.id}/${action}`,
        {},
      );
      referrals.retry();
      setNotice({
        tone: "ok",
        text: action === "approve" ? "اعتُمدت الإحالة." : "أُلغيت الإحالة.",
      });
    } catch (error) {
      setNotice({
        tone: "error",
        text: backendErrorMessage(error, "تعذّر تنفيذ الإجراء."),
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Container>
      <PageHeader
        title="إحالات السفراء"
        meta="اعتمد الإحالة لتُحتسب عمولتها، أو ألغِها."
      />

      {notice ? (
        <p
          className={
            notice.tone === "error"
              ? "admin-notice admin-notice--error"
              : "admin-notice"
          }
          role="status"
        >
          {notice.text}
        </p>
      ) : null}

      <Card className="admin-card">
        <DashboardResourceState
          state={referrals}
          onRetry={referrals.retry}
          emptyTitle="لا إحالات بعد"
          emptyDescription="تظهر هنا كل إحالة يسجّلها سفير."
        >
          {(rows) => {
            const visible = pendingOnly
              ? rows.filter((row) => row.status === "PENDING")
              : rows;
            const waiting = rows.filter(
              (row) => row.status === "PENDING",
            ).length;

            return (
              <>
                <div className="admin-toolbar">
                  {/*
                    «المعلَّقة» هي الافتراض: هذه شاشة عمل لا سجلّ تصفّح —
                    والأدمن يأتي إليها ليقرّر في المنتظر لا ليقرأ المنتهي.
                  */}
                  <button
                    type="button"
                    className={`bootcamps-chip${pendingOnly ? " bootcamps-chip--on" : ""}`}
                    aria-pressed={pendingOnly}
                    onClick={() => setPendingOnly(!pendingOnly)}
                  >
                    المعلَّقة فقط
                    <span aria-hidden> {formatArNumber(waiting)}</span>
                    <span className="visually-hidden">
                      {" "}
                      {formatArNumber(waiting)} إحالة
                    </span>
                  </button>
                  <p className="admin-toolbar__count" aria-live="polite">
                    {formatArNumber(visible.length)} من{" "}
                    {formatArNumber(rows.length)}
                  </p>
                </div>

                {visible.length === 0 ? (
                  <p className="admin-empty-line" role="status">
                    {pendingOnly
                      ? "لا إحالة تنتظر قراراً."
                      : "لا إحالات لعرضها."}
                  </p>
                ) : (
                  <div className="admin-table-scroll">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th scope="col">السفير</th>
                          <th scope="col">الرمز</th>
                          <th scope="col">المُحال</th>
                          <th scope="col">العمولة</th>
                          <th scope="col">التاريخ</th>
                          <th scope="col">الحالة</th>
                          <th scope="col">
                            <span className="visually-hidden">إجراءات</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {visible.map((row) => {
                          const status =
                            STATUS[row.status] ??
                            ({ text: row.status, tone: "muted" } as const);
                          const commission = Number(row.commissionAmount ?? 0);
                          const decidable = row.status === "PENDING";

                          return (
                            <tr key={row.id}>
                              <td>
                                {row.ambassador?.user?.fullName ?? "—"}
                                {row.ambassador?.user?.email ? (
                                  <small className="admin-table__sub">
                                    {row.ambassador.user.email}
                                  </small>
                                ) : null}
                              </td>
                              <td className="admin-table__code">
                                {row.ambassador?.code ?? "—"}
                              </td>
                              <td>
                                {row.subscription?.user?.fullName ?? "—"}
                                {row.subscription?.plan ? (
                                  <small className="admin-table__sub">
                                    {row.subscription.plan}
                                  </small>
                                ) : null}
                              </td>
                              <td>
                                {/* مبلغ مالي: بهللاته، والصفر رقم لا «مجاناً». */}
                                <SaudiRiyalAmount amount={commission} />
                              </td>
                              <td>{createdOn(row.createdAt)}</td>
                              <td>
                                <span
                                  className={`admin-pill admin-pill--${status.tone}`}
                                >
                                  {status.text}
                                </span>
                              </td>
                              <td>
                                {decidable ? (
                                  <div className="admin-table__actions">
                                    <Button
                                      variant="primary"
                                      size="sm"
                                      disabled={busyId !== null}
                                      onClick={() => void decide(row, "approve")}
                                    >
                                      {busyId === row.id ? "جارٍ…" : "اعتماد"}
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      disabled={busyId !== null}
                                      onClick={() => void decide(row, "cancel")}
                                    >
                                      إلغاء
                                    </Button>
                                  </div>
                                ) : (
                                  <span className="admin-table__sub">
                                    لا إجراء
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            );
          }}
        </DashboardResourceState>
      </Card>
    </Container>
  );
}
