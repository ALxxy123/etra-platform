import { useState } from "react";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { InputField } from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { API_URL, backendErrorMessage, backendPatch, backendPost } from "../lib/backendClient";
import { normalizeArabic } from "../lib/bootcampFilters";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import "./admin-tables.css";
import { confirmDialog } from '../components/ConfirmDialog/ConfirmDialog';

/**
 * إدارة الشهادات.
 *
 * `GET /certificates/admin` و`PATCH /certificates/admin/:id/revoke` كانا
 * جاهزين بلا واجهة، فلم يكن للأدمن سبيل لرؤية ما صدر ولا **لسحب شهادة**.
 * والسحب ليس ترفاً إدارياً: شهادة صدرت خطأً أو لطالب ثبت غشّه تبقى صالحة
 * أمام كل صاحب عمل يتحقّق منها ما لم تُسحب.
 */

type AdminCertificate = {
  id: string;
  certificateNumber: string;
  verificationCode: string;
  status: string;
  issuedAt: string | null;
  revokedAt: string | null;
  emailedAt: string | null;
  course: { title: string | null } | null;
  student: { fullName: string | null; email: string | null } | null;
};

const NO_ROWS: AdminCertificate[] = [];
const noRows = (rows: AdminCertificate[]) => rows.length === 0;

function issuedOn(iso: string | null): string {
  if (!iso) return "—";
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

export function AdminCertificates() {
  const certificates = useBackendResource<AdminCertificate[]>({
    path: "/certificates/admin",
    initial: NO_ROWS,
    isEmpty: noRows,
    errorMessage: "تعذّر تحميل الشهادات.",
  });
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  async function revoke(row: AdminCertificate) {
    /*
     * تأكيد يذكر الاسم والرقم: السحب لا رجعة له في الواجهة، والصفوف متشابهة
     * في نظرة سريعة — فتأكيد مبهم يسحب شهادة الطالب الخطأ.
     */
    const confirmed = (await confirmDialog(
      `سحب شهادة ${row.student?.fullName ?? "—"} رقم ${row.certificateNumber}؟\n` +
        "ستصير غير صالحة لكل من يتحقّق منها.",
    ));
    if (!confirmed) return;

    setBusyId(row.id);
    setNotice(null);
    try {
      await backendPatch(`/certificates/admin/${row.id}/revoke`, {});
      certificates.retry();
      setNotice({ tone: "ok", text: "سُحبت الشهادة." });
    } catch (error) {
      setNotice({
        tone: "error",
        text: backendErrorMessage(error, "تعذّر سحب الشهادة."),
      });
    } finally {
      setBusyId(null);
    }
  }

  async function resend(row: AdminCertificate) {
    setBusyId(row.id); setNotice(null);
    try {
      const result = await backendPost<{ emailed: boolean }>(`/certificates/admin/${row.id}/resend`, {});
      certificates.retry();
      setNotice(result.emailed
        ? { tone: "ok", text: "أُعيد إرسال الشهادة." }
        : { tone: "error", text: "لم يقبل مزوّد البريد الرسالة. يمكنك المحاولة لاحقاً." });
    }
    catch (error) { setNotice({ tone: "error", text: backendErrorMessage(error, "تعذّر إرسال الشهادة.") }); }
    finally { setBusyId(null); }
  }

  return (
    <Container>
      <PageHeader
        title="الشهادات"
        meta="كل شهادة صدرت، وسحب ما صدر خطأً."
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
          state={certificates}
          onRetry={certificates.retry}
          emptyTitle="لا شهادات بعد"
          emptyDescription="تظهر هنا كل شهادة تصدر عند إتمام معسكر."
        >
          {(rows) => {
            const needle = normalizeArabic(query);
            const visible = needle
              ? rows.filter((row) =>
                  normalizeArabic(
                    [
                      row.certificateNumber,
                      row.student?.fullName ?? "",
                      row.student?.email ?? "",
                      row.course?.title ?? "",
                    ].join(" "),
                  ).includes(needle),
                )
              : rows;

            return (
              <>
                <div className="admin-toolbar">
                  <InputField
                    label="بحث"
                    id="cert-search"
                    type="search"
                    value={query}
                    placeholder="بالرقم أو الاسم أو البريد أو المعسكر"
                    onChange={(event) => setQuery(event.target.value)}
                  />
                  <p className="admin-toolbar__count" aria-live="polite">
                    {needle
                      ? `${formatArNumber(visible.length)} من ${formatArNumber(rows.length)}`
                      : `${formatArNumber(rows.length)} شهادة`}
                  </p>
                </div>

                {visible.length === 0 ? (
                  <p className="admin-empty-line" role="status">
                    لا شهادة تطابق بحثك.
                  </p>
                ) : (
                  <div className="admin-table-scroll">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th scope="col">الرقم</th>
                          <th scope="col">الطالب</th>
                          <th scope="col">المعسكر</th>
                          <th scope="col">الإصدار</th>
                          <th scope="col">الحالة</th>
                          <th scope="col">البريد</th>
                          <th scope="col">
                            <span className="visually-hidden">إجراءات</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {visible.map((row) => {
                          const revoked = row.status === "REVOKED";
                          return (
                            <tr key={row.id}>
                              <th scope="row" className="admin-table__code">
                                {row.certificateNumber}
                              </th>
                              <td>
                                {row.student?.fullName ?? "—"}
                                {row.student?.email ? (
                                  <small className="admin-table__sub">
                                    {row.student.email}
                                  </small>
                                ) : null}
                              </td>
                              <td>{row.course?.title ?? "—"}</td>
                              <td>{issuedOn(row.issuedAt)}</td>
                              <td>
                                <span
                                  className={`admin-pill admin-pill--${revoked ? "danger" : "ok"}`}
                                >
                                  {revoked ? "مسحوبة" : "سارية"}
                                </span>
                              </td>
                              <td>{row.emailedAt ? "مُرسلة" : "لم تُرسل"}</td>
                              <td>
                                <div className="admin-table__actions">
                                  {/*
                                    رابط التحقّق العام: الأدمن يرى ما يراه صاحب
                                    العمل بالضبط قبل أن يقرّر السحب.
                                  */}
                                  <a
                                    className="etra-btn etra-btn--ghost etra-btn--sm"
                                    href={revoked ? `/verify/${row.verificationCode}` : `${API_URL}/certificates/document/${row.verificationCode}`}
                                    target="_blank"
                                    rel="noreferrer noopener"
                                  >
                                    معاينة
                                  </a>
                                  {revoked ? null : (
                                    <Button
                                      variant="danger"
                                      size="sm"
                                      disabled={busyId !== null}
                                      onClick={() => void revoke(row)}
                                    >
                                      {busyId === row.id ? "جارٍ…" : "سحب"}
                                    </Button>
                                  )}
                                  {revoked ? null : <Button variant="secondary" size="sm" disabled={busyId !== null} onClick={() => void resend(row)}>
                                    {busyId === row.id ? "جارٍ…" : "إعادة الإرسال"}
                                  </Button>}
                                </div>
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
