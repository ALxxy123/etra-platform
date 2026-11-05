import { FinanceLookup } from "../components/FinanceLookup/FinanceLookup";
import { useState } from "react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { InputField, TextAreaField } from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { Table } from "../components/Table/Table";
import {
  backendDelete,
  backendErrorMessage,
  backendPost,
} from "../lib/backendClient";
import { formatArCurrency, formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import { confirmDialog } from '../components/ConfirmDialog/ConfirmDialog';

type AccessGrant = {
  id: string;
  reason: string;
  note: string | null;
  listPriceSnapshot: string | number;
  revokedAt: string | null;
  createdAt: string;
  student: { id: string; fullName: string; email: string } | null;
  course: { id: string; title: string } | null;
  grantedBy: { id: string; fullName: string } | null;
};

type GrantsPage = {
  items: AccessGrant[];
  total: number;
  page: number;
  pageSize: number;
  totalValue: number;
};

const EMPTY: GrantsPage = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 50,
  totalValue: 0,
};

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
 * المقاعد الممنوحة — مقعد في معسكر مدفوع يُفتح بقرار إداري بلا دفع.
 *
 * الشاشة تقول صراحةً إن هذه القيم **خارج الإيرادات**: مجموعٌ بجانب تقرير
 * الإيرادات بلا هذا التوضيح يجعل من يقارنهما يظنّ أن في الدفاتر نقصاً.
 */
export function AdminAccessGrantsPage({
  readOnly = false,
}: {
  readOnly?: boolean;
}) {
  const [page, setPage] = useState(1);
  const [studentId, setStudentId] = useState("");
  const [courseId, setCourseId] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const grants = useBackendResource<GrantsPage>({
    path: `/access-grants/admin?page=${page}&pageSize=50`,
    initial: EMPTY,
    isEmpty: (value) => value.items.length === 0,
    errorMessage: "تعذّر تحميل دفتر المنح.",
  });

  async function grant(): Promise<void> {
    setError(null);
    setSuccess(null);
    if (!studentId || !courseId) {
      setError("اختر الطالب والمعسكر أولاً.");
      return;
    }
    if (reason.trim().length < 3) {
      // سببٌ غير مكتوب يجعل الدفتر غير قابل للمراجعة بعد شهر.
      setError("اكتب سبب المنحة — «فائز مسابقة رمضان» مثلاً.");
      return;
    }
    setSaving(true);
    try {
      await backendPost("/access-grants/admin", {
        studentId: studentId.trim(),
        courseId: courseId.trim(),
        reason: reason.trim(),
        note: note.trim() || undefined,
      });
      setSuccess("مُنح المقعد وفُتح المعسكر للطالب.");
      setStudentId("");
      setCourseId("");
      setReason("");
      setNote("");
      grants.retry();
    } catch (caught) {
      setError(backendErrorMessage(caught, "تعذّر منح المقعد."));
    } finally {
      setSaving(false);
    }
  }

  async function revoke(id: string): Promise<void> {
    if (
      !(await confirmDialog(
        "سحب المنحة يغلق الوصول الممنوح فقط ويحفظ أي شراء لاحق. متأكّد؟",
      ))
    )
      return;
    setError(null);
    setSuccess(null);
    try {
      await backendDelete(`/access-grants/admin/${id}`);
      setSuccess("سُحبت المنحة. أي وصول مدفوع لاحق يبقى محفوظاً.");
      grants.retry();
    } catch (caught) {
      setError(backendErrorMessage(caught, "تعذّر سحب المنحة."));
    }
  }

  return (
    <Container>
      <PageHeader
        title="المقاعد الممنوحة"
        subtitle="فتح معسكر مدفوع لشخص بقرار إداري — فائز مسابقة مثلاً."
      />

      <Card>
        <p className="etra-body">
          المقاعد الممنوحة <strong>لا تدخل الإيرادات</strong>: لم يُدفع فيها
          شيء، ولا تُقيَّد حصة مرشد عنها. القيمة أدناه تقديرية — سعر المعسكر وقت
          المنح — وهي هنا لتعرف كم مقعداً وُهب وبكم، لا لتُجمع مع المبيعات.
        </p>
      </Card>

      <div className="admin-stat-grid">
        <Card>
          <p className="etra-caption">عدد المقاعد الممنوحة</p>
          <p className="etra-h3">{formatArNumber(grants.data.total)}</p>
        </Card>
        <Card>
          <p className="etra-caption">قيمتها التقديرية</p>
          <p className="etra-h3">{formatArCurrency(grants.data.totalValue)}</p>
        </Card>
      </div>

      {!readOnly ? (
        <Card>
          <h2 className="etra-h4">منح مقعد</h2>
          <div className="admin-form-grid">
            <FinanceLookup
              kind="students"
              value={studentId}
              onChange={setStudentId}
              disabled={saving}
            />
            <FinanceLookup
              kind="courses"
              value={courseId}
              onChange={setCourseId}
              disabled={saving}
            />
            <InputField
              label="السبب"
              value={reason}
              placeholder="فائز مسابقة رمضان"
              onChange={(event) => setReason(event.target.value)}
            />
            <TextAreaField
              label="ملاحظة (اختيارية)"
              rows={2}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>

          {error ? (
            <p className="etra-form-error" role="alert">
              {error}
            </p>
          ) : null}
          {success ? (
            <p className="etra-form-success" role="status">
              {success}
            </p>
          ) : null}

          <Button onClick={grant} disabled={saving}>
            {saving ? "جارٍ المنح…" : "منح المقعد"}
          </Button>
        </Card>
      ) : null}

      <DashboardResourceState
        state={grants}
        emptyTitle="لا مقاعد ممنوحة بعد"
        emptyDescription="ستظهر هنا كل المقاعد التي تُفتح بقرار إداري."
        onRetry={grants.retry}
      >
        {(data) => (
          <>
            <Table
              rows={data.items}
              rowKey={(row) => row.id}
              columns={[
                {
                  key: "student",
                  header: "الطالب",
                  render: (row) => row.student?.fullName ?? "—",
                },
                {
                  key: "course",
                  header: "المعسكر",
                  render: (row) => row.course?.title ?? "—",
                },
                { key: "reason", header: "السبب", render: (row) => row.reason },
                {
                  key: "value",
                  header: "القيمة التقديرية",
                  render: (row) =>
                    formatArCurrency(Number(row.listPriceSnapshot)),
                },
                {
                  key: "grantedBy",
                  header: "منحها",
                  render: (row) => row.grantedBy?.fullName ?? "—",
                },
                {
                  key: "createdAt",
                  header: "التاريخ",
                  render: (row) => formatDate(row.createdAt),
                },
                {
                  key: "state",
                  header: "الحالة",
                  render: (row) =>
                    row.revokedAt ? (
                      <Badge tone="gray">مسحوبة</Badge>
                    ) : (
                      <Badge tone="success">فعّالة</Badge>
                    ),
                },
                {
                  key: "actions",
                  header: "",
                  render: (row) =>
                    readOnly || row.revokedAt ? null : (
                      <Button
                        variant="secondary"
                        onClick={() => void revoke(row.id)}
                      >
                        سحب
                      </Button>
                    ),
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
                صفحة {formatArNumber(data.page)}
              </span>
              <Button
                variant="secondary"
                disabled={data.page * data.pageSize >= data.total}
                onClick={() => setPage((current) => current + 1)}
              >
                التالي
              </Button>
            </div>
          </>
        )}
      </DashboardResourceState>
    </Container>
  );
}

export default AdminAccessGrantsPage;
