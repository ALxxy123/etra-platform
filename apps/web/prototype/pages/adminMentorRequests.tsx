import { useMemo, useState } from "react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import {
  SelectField,
  TextAreaField,
} from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { Table } from "../components/Table/Table";
import { backendErrorMessage, backendPatch } from "../lib/backendClient";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";

export type MentorApplication = {
  id: string;
  fullName: string;
  email: string;
  phone?: string | null;
  domain: string;
  yearsOfExperience: number;
  link?: string | null;
  bio: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewNote?: string | null;
  reviewedAt?: string | null;
  reviewedBy?: { id: string; fullName: string } | null;
  createdAt: string;
};

const NO_APPLICATIONS: MentorApplication[] = [];

const STATUS_LABEL: Record<MentorApplication["status"], string> = {
  PENDING: "قيد المراجعة",
  APPROVED: "مقبول",
  REJECTED: "مرفوض",
};

function statusTone(
  status: MentorApplication["status"],
): "success" | "warning" | "gray" {
  if (status === "APPROVED") return "success";
  if (status === "REJECTED") return "gray";
  return "warning";
}

function formatDate(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ar-SA", {
    dateStyle: "medium",
    timeZone: "Asia/Riyadh",
    calendar: "gregory",
    numberingSystem: "latn",
  }).format(date);
}

/**
 * طلبات انضمام الإرشاد.
 *
 * القبول ليس تغيير حالة فحسب: الخادم يُنشئ حساب المرشد ويرسل له رابط تعيين
 * كلمة المرور. ولذلك يُطلب تأكيد صريح قبله — إجراء يُنشئ حساباً ويُرسل بريداً
 * لا يصحّ أن يمرّ بضغطة واحدة.
 */
export function AdminMentorRequests() {
  const [statusFilter, setStatusFilter] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const applicationsResource = useBackendResource<MentorApplication[]>({
    path: statusFilter
      ? `/mentor-applications/admin?status=${statusFilter}`
      : "/mentor-applications/admin",
    initial: NO_APPLICATIONS,
    isEmpty: (items) => items.length === 0,
    errorMessage: "تعذّر تحميل طلبات انضمام الإرشاد.",
  });
  const applications = applicationsResource.data;

  const pendingCount = useMemo(
    () => applications.filter((row) => row.status === "PENDING").length,
    [applications],
  );

  async function review(
    row: MentorApplication,
    status: "APPROVED" | "REJECTED",
  ) {
    const confirmText =
      status === "APPROVED"
        ? `قبول ${row.fullName}؟ سيُنشأ له حساب مرشد ويصله رابط لتعيين كلمة المرور.`
        : `رفض طلب ${row.fullName}؟ سيصله بريد بذلك.`;
    if (!window.confirm(confirmText)) return;

    setBusyId(row.id);
    setError(null);
    setNotice(null);
    try {
      await backendPatch(`/mentor-applications/admin/${row.id}`, {
        status,
        ...(note.trim() ? { reviewNote: note.trim() } : {}),
      });
      setNote("");
      setOpenId(null);
      applicationsResource.retry();
      setNotice(
        status === "APPROVED"
          ? `قُبل ${row.fullName} — أُنشئ حسابه وأُرسل له رابط تعيين كلمة المرور.`
          : `رُفض طلب ${row.fullName}.`,
      );
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر تنفيذ القرار."));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Container>
      <PageHeader
        title="طلبات انضمام إرشاد"
        subtitle={
          pendingCount
            ? `${formatArNumber(pendingCount)} طلب ينتظر قراراً`
            : "لا طلبات تنتظر قراراً"
        }
      />

      <div style={{ maxWidth: 260, marginBottom: 16 }}>
        <SelectField
          id="ma-filter"
          label="الحالة"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="">الكل</option>
          <option value="PENDING">قيد المراجعة</option>
          <option value="APPROVED">مقبول</option>
          <option value="REJECTED">مرفوض</option>
        </SelectField>
      </div>

      {error ? (
        <p
          className="etra-small"
          role="alert"
          style={{ fontWeight: 700, marginBottom: 12 }}
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          className="etra-small"
          role="status"
          style={{ fontWeight: 700, marginBottom: 12 }}
        >
          {notice}
        </p>
      ) : null}

      <DashboardResourceState
        state={applicationsResource}
        emptyTitle="لا توجد طلبات بهذا الفلتر"
        onRetry={applicationsResource.retry}
      >
        {() => (
          <>
            <Table
              rowKey={(r) => r.id}
              rows={applications}
              columns={[
                { key: "name", header: "المتقدّم", render: (r) => r.fullName },
                { key: "domain", header: "المجال", render: (r) => r.domain },
                {
                  key: "years",
                  header: "الخبرة",
                  render: (r) => `${formatArNumber(r.yearsOfExperience)} سنة`,
                },
                {
                  key: "date",
                  header: "التاريخ",
                  render: (r) => formatDate(r.createdAt),
                },
                {
                  key: "status",
                  header: "الحالة",
                  render: (r) => (
                    <Badge tone={statusTone(r.status)}>
                      {STATUS_LABEL[r.status]}
                    </Badge>
                  ),
                },
                {
                  key: "actions",
                  header: "",
                  render: (r) => (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setOpenId(openId === r.id ? null : r.id)}
                    >
                      {openId === r.id ? "إخفاء" : "التفاصيل"}
                    </Button>
                  ),
                },
              ]}
            />

            {applications
              .filter((row) => row.id === openId)
              .map((row) => (
                <Card
                  key={row.id}
                  style={{ marginTop: 16, display: "grid", gap: 12 }}
                >
                  <h3 className="etra-h3" style={{ margin: 0 }}>
                    {row.fullName}
                  </h3>
                  <dl
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: 10,
                      margin: 0,
                    }}
                  >
                    <div>
                      <dt className="etra-small">البريد</dt>
                      <dd
                        style={{
                          margin: 0,
                          direction: "ltr",
                          textAlign: "start",
                        }}
                      >
                        {row.email}
                      </dd>
                    </div>
                    <div>
                      <dt className="etra-small">الجوال</dt>
                      <dd
                        style={{
                          margin: 0,
                          direction: "ltr",
                          textAlign: "start",
                        }}
                      >
                        {row.phone || "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="etra-small">الرابط</dt>
                      <dd style={{ margin: 0 }}>
                        {row.link ? (
                          <a
                            href={row.link}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            فتح
                          </a>
                        ) : (
                          "—"
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="etra-small">المراجع</dt>
                      <dd style={{ margin: 0 }}>
                        {row.reviewedBy?.fullName ?? "—"}
                        {row.reviewedAt
                          ? ` · ${formatDate(row.reviewedAt)}`
                          : ""}
                      </dd>
                    </div>
                  </dl>

                  <div>
                    <p
                      className="etra-small"
                      style={{ margin: "0 0 4px", fontWeight: 700 }}
                    >
                      النبذة
                    </p>
                    <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>
                      {row.bio}
                    </p>
                  </div>

                  {row.reviewNote ? (
                    <p className="etra-small" style={{ margin: 0 }}>
                      ملاحظة المراجعة: {row.reviewNote}
                    </p>
                  ) : null}

                  {row.status === "PENDING" ? (
                    <>
                      <TextAreaField
                        id={`ma-note-${row.id}`}
                        label="ملاحظة للمتقدّم (اختيارية — تصله في البريد)"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        rows={2}
                      />
                      <div style={{ display: "flex", gap: 8 }}>
                        <Button
                          variant="primary"
                          disabled={busyId === row.id}
                          onClick={() => review(row, "APPROVED")}
                        >
                          {busyId === row.id ? "جارٍ..." : "قبول وإنشاء الحساب"}
                        </Button>
                        <Button
                          variant="danger"
                          disabled={busyId === row.id}
                          onClick={() => review(row, "REJECTED")}
                        >
                          رفض
                        </Button>
                      </div>
                    </>
                  ) : null}
                </Card>
              ))}
          </>
        )}
      </DashboardResourceState>
    </Container>
  );
}
