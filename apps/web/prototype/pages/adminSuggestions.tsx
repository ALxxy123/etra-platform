import { useState } from "react";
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

export type SuggestionStatus =
  | "NEW"
  | "REVIEWING"
  | "ACCEPTED"
  | "DECLINED";

export type Suggestion = {
  id: string;
  message: string;
  name?: string | null;
  email?: string | null;
  status: SuggestionStatus;
  adminNote?: string | null;
  reviewedAt?: string | null;
  reviewedBy?: { id: string; fullName: string } | null;
  user?: { id: string; fullName: string; email: string } | null;
  createdAt: string;
};

type SuggestionPage = {
  items: Suggestion[];
  total: number;
  page: number;
  pageSize: number;
};

const EMPTY_PAGE: SuggestionPage = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 20,
};

const STATUS_LABEL: Record<SuggestionStatus, string> = {
  NEW: "جديد",
  REVIEWING: "قيد الدراسة",
  ACCEPTED: "مقبول",
  DECLINED: "مرفوض",
};

function statusTone(
  status: SuggestionStatus,
): "success" | "warning" | "gray" | "brand" {
  if (status === "ACCEPTED") return "success";
  if (status === "DECLINED") return "gray";
  if (status === "REVIEWING") return "warning";
  // الجديد يلفت لا ينذر — الاقتراح غير المقروء ليس عطلاً.
  return "brand";
}

function formatDate(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ar-SA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Riyadh",
    calendar: "gregory",
    numberingSystem: "latn",
  }).format(date);
}

/** من أرسله: حسابه إن كان داخلاً، وإلا اسمه المكتوب، وإلا زائر. */
function author(row: Suggestion): string {
  if (row.user) return row.user.fullName;
  if (row.name) return row.name;
  return "زائر";
}

/** سطر واحد للجدول — النصّ الكامل في بطاقة التفاصيل. */
function excerpt(message: string): string {
  const line = message.replace(/\s+/g, " ").trim();
  return line.length > 70 ? `${line.slice(0, 70)}…` : line;
}

/**
 * اقتراحات الزوّار.
 *
 * تصل من ودجت الدعم في الموقع العام — يكتبها **أي شخص** بلا حساب، فقد لا يكون
 * لها صاحب ولا بريد. ولذلك لا يُرسَل قرار الأدمن إلى أحد: هو تصنيف داخلي
 * للفريق، والوعد بالردّ يقتصر على من ترك بريده.
 */
export function AdminSuggestions() {
  const [statusFilter, setStatusFilter] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const resource = useBackendResource<SuggestionPage>({
    path: statusFilter
      ? `/suggestions/admin?status=${statusFilter}&pageSize=100`
      : "/suggestions/admin?pageSize=100",
    initial: EMPTY_PAGE,
    isEmpty: (page) => page.items.length === 0,
    errorMessage: "تعذّر تحميل الاقتراحات.",
  });
  const suggestions = resource.data.items;
  const newCount = suggestions.filter((row) => row.status === "NEW").length;

  async function review(row: Suggestion, status: SuggestionStatus) {
    setBusyId(row.id);
    setError(null);
    setNotice(null);
    try {
      await backendPatch(`/suggestions/admin/${row.id}`, {
        status,
        // `null` يمسح ملاحظة سابقة — والحقل الفارغ قرارٌ لا سهو.
        adminNote: note.trim() || null,
      });
      setNote("");
      setOpenId(null);
      resource.retry();
      setNotice(`حُدّثت حالة الاقتراح إلى «${STATUS_LABEL[status]}».`);
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر تحديث الاقتراح."));
    } finally {
      setBusyId(null);
    }
  }

  function toggle(row: Suggestion) {
    const next = openId === row.id ? null : row.id;
    setOpenId(next);
    setNote(next ? (row.adminNote ?? "") : "");
  }

  return (
    <Container>
      <PageHeader
        title="اقتراحات الزوّار"
        subtitle={
          newCount
            ? `${formatArNumber(newCount)} اقتراح جديد لم يُراجَع`
            : "لا اقتراحات جديدة"
        }
      />

      <div style={{ maxWidth: 260, marginBottom: 16 }}>
        <SelectField
          id="sug-filter"
          label="الحالة"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="">الكل</option>
          <option value="NEW">جديد</option>
          <option value="REVIEWING">قيد الدراسة</option>
          <option value="ACCEPTED">مقبول</option>
          <option value="DECLINED">مرفوض</option>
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
        state={resource}
        emptyTitle="لا توجد اقتراحات بهذا الفلتر"
        onRetry={resource.retry}
      >
        {() => (
          <>
            <Table
              rowKey={(r) => r.id}
              rows={suggestions}
              columns={[
                {
                  key: "message",
                  header: "الاقتراح",
                  render: (r) => excerpt(r.message),
                },
                { key: "author", header: "المُرسِل", render: (r) => author(r) },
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
                    <Button size="sm" variant="ghost" onClick={() => toggle(r)}>
                      {openId === r.id ? "إخفاء" : "التفاصيل"}
                    </Button>
                  ),
                },
              ]}
            />

            {suggestions
              .filter((row) => row.id === openId)
              .map((row) => (
                <Card
                  key={row.id}
                  style={{ marginTop: 16, display: "grid", gap: 12 }}
                >
                  <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 15 }}>
                    {row.message}
                  </p>

                  <dl
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: 10,
                      margin: 0,
                    }}
                  >
                    <div>
                      <dt className="etra-small">المُرسِل</dt>
                      <dd style={{ margin: 0 }}>{author(row)}</dd>
                    </div>
                    <div>
                      <dt className="etra-small">البريد</dt>
                      <dd
                        style={{
                          margin: 0,
                          direction: "ltr",
                          textAlign: "start",
                        }}
                      >
                        {row.email || row.user?.email || "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="etra-small">وصل في</dt>
                      <dd style={{ margin: 0 }}>{formatDate(row.createdAt)}</dd>
                    </div>
                    <div>
                      <dt className="etra-small">آخر مراجعة</dt>
                      <dd style={{ margin: 0 }}>
                        {row.reviewedBy?.fullName ?? "—"}
                        {row.reviewedAt
                          ? ` · ${formatDate(row.reviewedAt)}`
                          : ""}
                      </dd>
                    </div>
                  </dl>

                  {row.email || row.user?.email ? (
                    <a
                      className="etra-small"
                      href={`mailto:${row.email || row.user?.email}?subject=${encodeURIComponent(
                        "ردّ على اقتراحك في إترا",
                      )}`}
                    >
                      الردّ على صاحب الاقتراح بالبريد
                    </a>
                  ) : (
                    <p className="etra-small" style={{ margin: 0 }}>
                      أُرسل بلا بريد — لا سبيل للردّ عليه.
                    </p>
                  )}

                  <TextAreaField
                    id={`sug-note-${row.id}`}
                    label="ملاحظة داخلية (للفريق فقط — لا تصل صاحب الاقتراح)"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={2}
                  />

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <Button
                      variant="ghost"
                      disabled={busyId === row.id}
                      onClick={() => review(row, "REVIEWING")}
                    >
                      قيد الدراسة
                    </Button>
                    <Button
                      variant="primary"
                      disabled={busyId === row.id}
                      onClick={() => review(row, "ACCEPTED")}
                    >
                      {busyId === row.id ? "جارٍ..." : "قبول"}
                    </Button>
                    <Button
                      variant="danger"
                      disabled={busyId === row.id}
                      onClick={() => review(row, "DECLINED")}
                    >
                      رفض
                    </Button>
                  </div>
                </Card>
              ))}
          </>
        )}
      </DashboardResourceState>
    </Container>
  );
}
