import { useState } from "react";
import { useParams } from "react-router-dom";
import { Avatar } from "../../components/Avatar/Avatar";
import { Badge } from "../../components/Badge/Badge";
import { Button } from "../../components/Button/Button";
import { Card } from "../../components/Card/Card";
import { Container } from "../../components/Container/Container";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { backendErrorMessage, backendPatch } from "../../lib/backendClient";
import { formatArNumber } from "../../lib/formatAr";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import { roleLabel, statusLabel } from "./shared";
import type { AdminUser } from "./shared";

const EMPTY_ADMIN_USER_DETAIL: AdminUser = {
  id: "",
  fullName: "",
  email: "",
  role: "",
  status: "",
};

export function AdminStudentDetail() {
  return <AdminUserDetail expectedRole="STUDENT" title="تفاصيل الطالب" />;
}

export function AdminMentorDetail() {
  return <AdminUserDetail expectedRole="MENTOR" title="تفاصيل المرشد" />;
}

export function AdminAmbassadorDetail() {
  return <AdminUserDetail expectedRole="AMBASSADOR" title="تفاصيل السفير" />;
}

function AdminUserDetail({
  expectedRole,
  title,
}: {
  expectedRole: string;
  title: string;
}) {
  const { id } = useParams();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const user = useBackendResource<AdminUser>({
    path: id ? `/users/${id}` : null,
    initial: EMPTY_ADMIN_USER_DETAIL,
    isEmpty: (value) => !value.id,
    errorMessage: "تعذّر تحميل بيانات المستخدم",
  });

  async function toggleStatus(data: AdminUser) {
    setBusy(true);
    setActionError("");
    try {
      await backendPatch(`/users/${data.id}/status`, {
        status: data.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE",
      });
      user.retry();
    } catch (error) {
      setActionError(backendErrorMessage(error, "تعذّر تحديث حالة المستخدم"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Container>
      <PageHeader title={title} />
      <DashboardResourceState
        state={user}
        emptyTitle="لم يتم تحديد مستخدم"
        notFoundTitle="المستخدم غير موجود"
        onRetry={user.retry}
      >
        {(data) => (
          <Card style={{ display: "grid", gap: 16 }}>
            {data.role !== expectedRole ? (
              <p role="alert" className="etra-small">
                هذا الحساب مسجّل بدور {roleLabel(data.role)} وليس الدور المتوقع
                لهذا الرابط.
              </p>
            ) : null}
            <div className="admin-user-hero">
              <Avatar
                name={data.fullName}
                src={data.avatarUrl ?? undefined}
                size="xxl"
                viewable
                caption={roleLabel(data.role)}
              />
              <div>
                <h2>{data.fullName}</h2>
                <p>
                  {roleLabel(data.role)} ·{" "}
                  <span dir="ltr">{data.email}</span>
                </p>
                {!data.avatarUrl ? (
                  <p className="etra-small">لم يرفع صورة شخصية بعد.</p>
                ) : null}
              </div>
            </div>
            {/* الاسم والبريد في الرأس أعلاه؛ هنا بقية الحقول، والعنوان فوق قيمته. */}
            <div className="admin-user-fields">
              <div>
                <span className="etra-small">الدور</span>
                <strong>{roleLabel(data.role)}</strong>
              </div>
              <div>
                <span className="etra-small">الحالة</span>
                <Badge tone={data.status === "ACTIVE" ? "success" : "warning"}>
                  {statusLabel(data.status)}
                </Badge>
              </div>
              {data.phone ? (
                <div>
                  <span className="etra-small">الجوال</span>
                  <strong dir="ltr">{data.phone}</strong>
                </div>
              ) : null}
              {data.createdAt ? (
                <div>
                  <span className="etra-small">تاريخ الإنشاء</span>
                  <strong>
                    {new Intl.DateTimeFormat("ar-SA", {
                      dateStyle: "medium",
                    }).format(new Date(data.createdAt))}
                  </strong>
                </div>
              ) : null}
              {data.lastLoginAt ? (
                <div>
                  <span className="etra-small">آخر دخول</span>
                  <strong>
                    {new Intl.DateTimeFormat("ar-SA", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(data.lastLoginAt))}
                  </strong>
                </div>
              ) : null}
            </div>
            {data.bio ? <p className="etra-body">{data.bio}</p> : null}
            {actionError ? (
              <p role="alert" className="etra-small">
                {actionError}
              </p>
            ) : null}
            <div>
              <Button
                variant={data.status === "ACTIVE" ? "danger" : "primary"}
                disabled={busy}
                onClick={() => void toggleStatus(data)}
              >
                {busy
                  ? "جارٍ الحفظ…"
                  : data.status === "ACTIVE"
                    ? "تعليق الحساب"
                    : "تفعيل الحساب"}
              </Button>
            </div>
          </Card>
        )}
      </DashboardResourceState>
      {/*
        معسكرات هذا الشخص — الجواب على «ما المفتوح له؟» من ناحيته هو، لا من
        ناحية المعسكر. تُعرض للطلاب وحدهم: المرشد لا يشتري معسكراً.
      */}
      {expectedRole === "STUDENT" && id ? (
        <AdminStudentBootcamps studentId={id} />
      ) : null}
    </Container>
  );
}

type StudentBootcamp = {
  enrollmentId: string;
  course: { id: string; title: string; slug: string; startsAt: string | null };
  enrollmentStatus: string;
  hasAccess: boolean;
  enrolledAt: string | null;
  progressPercent: number;
  attended: number;
  totalSessions: number;
  attendanceRate: number;
  certificate: { id: string; status: string } | null;
  amountPaid: number | null;
};

const NO_STUDENT_BOOTCAMPS: StudentBootcamp[] = [];

/** معسكرات طالب بعينه — بطاقة داخل صفحته في لوحة الأدمن. */
function AdminStudentBootcamps({ studentId }: { studentId: string }) {
  const bootcamps = useBackendResource<StudentBootcamp[]>({
    path: `/courses/bootcamps/admin/student/${studentId}`,
    initial: NO_STUDENT_BOOTCAMPS,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: "تعذّر تحميل معسكرات الطالب.",
  });

  return (
    <Card className="admin-card" style={{ marginBlockStart: 20 }}>
      <h2 className="etra-h4">معسكراته</h2>
      <DashboardResourceState
        state={bootcamps}
        onRetry={bootcamps.retry}
        emptyTitle="لا معسكرات"
        emptyDescription="لم يشترك هذا الطالب في أي معسكر بعد."
      >
        {(rows) => (
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">المعسكر</th>
                  <th scope="col">الوصول</th>
                  <th scope="col">الحضور</th>
                  <th scope="col">التقدّم</th>
                  <th scope="col">المدفوع</th>
                  <th scope="col">الشهادة</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.enrollmentId}>
                    <th scope="row">
                      <Button
                        size="sm"
                        variant="ghost"
                        to={`/admin/bootcamps/${row.course.id}`}
                      >
                        {row.course.title}
                      </Button>
                    </th>
                    <td>
                      <Badge tone={row.hasAccess ? "success" : "error"}>
                        {row.hasAccess ? "مفتوح" : "مسحوب"}
                      </Badge>
                    </td>
                    <td>
                      {row.totalSessions === 0
                        ? "لا جلسات بعد"
                        : `${formatArNumber(row.attended)} من ${formatArNumber(row.totalSessions)} — ${formatArNumber(row.attendanceRate)}٪`}
                    </td>
                    <td>{formatArNumber(row.progressPercent)}٪</td>
                    <td>
                      {row.amountPaid === null ? (
                        "—"
                      ) : (
                        <SaudiRiyalAmount amount={row.amountPaid} />
                      )}
                    </td>
                    <td>
                      {row.certificate
                        ? row.certificate.status === "REVOKED"
                          ? "مسحوبة"
                          : "صادرة"
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DashboardResourceState>
    </Card>
  );
}
