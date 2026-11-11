import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Table } from "../components/Table/Table";
import { backendErrorMessage, backendPost } from "../lib/backendClient";
import { formatPlayerTime } from "../lib/youtubePlayer";
import { useBackendResource } from "../lib/useBackendResource";

type PreviewRequest = {
  id: string;
  title: string;
  durationSeconds: number;
  module: {
    title: string;
    course: {
      id: string;
      title: string;
      mentor: { fullName: string | null } | null;
    };
  };
};

const NONE: PreviewRequest[] = [];

/**
 * دروس علّمها مرشد «تجريبي مجاني» وتنتظر قرار الأدمن.
 *
 * لا تظهر البطاقة إلا وفيها طلب: الدرس الأول من كل معسكر مجاني تلقائياً ولا
 * يمرّ من هنا، فالطلبات هنا قليلة ولا تستحق مساحة دائمة.
 */
export function AdminPreviewRequests() {
  const requests = useBackendResource<PreviewRequest[]>({
    path: "/content/admin/preview-requests",
    initial: NONE,
    isEmpty: (value) => value.length === 0,
    errorMessage: "تعذّر جلب طلبات المعاينة المجانية.",
  });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(id: string, decision: "approve" | "reject") {
    setBusyId(id);
    setError(null);
    try {
      await backendPost(`/content/admin/lessons/${id}/preview/${decision}`, {});
      requests.retry();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر حفظ القرار."));
    } finally {
      setBusyId(null);
    }
  }

  const failure = error ?? (requests.status === "error" ? requests.error : null);
  if (requests.data.length === 0 && !failure) return null;

  return (
    <Card style={{ marginBottom: 16, display: "grid", gap: 10 }}>
      <strong>طلبات المعاينة المجانية</strong>
      <p className="etra-small">
        دروس طلب المرشد فتحها مجاناً للزوار. لا تُفتح قبل موافقتك، والرفض
        يُبقي الدرس مدفوعاً.
      </p>
      {failure ? (
        <p className="etra-small" role="alert" style={{ fontWeight: 700 }}>
          {failure}
        </p>
      ) : null}
      {requests.data.length > 0 ? (
        <Table
          rows={requests.data}
          rowKey={(row) => row.id}
          columns={[
            { key: "course", header: "المعسكر", render: (row: PreviewRequest) => row.module.course.title },
            {
              key: "lesson",
              header: "الدرس",
              render: (row: PreviewRequest) => (
                <Link to={`/admin/preview/courses/${row.module.course.id}/lessons/${row.id}`}>
                  {row.title}
                </Link>
              ),
            },
            {
              key: "mentor",
              header: "المرشد",
              render: (row: PreviewRequest) => row.module.course.mentor?.fullName ?? "—",
            },
            {
              key: "duration",
              header: "المدة",
              render: (row: PreviewRequest) =>
                row.durationSeconds > 0 ? formatPlayerTime(row.durationSeconds) : "—",
            },
            {
              key: "actions",
              header: "القرار",
              render: (row: PreviewRequest) => (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={busyId === row.id}
                    onClick={() => void decide(row.id, "approve")}
                  >
                    موافقة
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busyId === row.id}
                    onClick={() => void decide(row.id, "reject")}
                  >
                    رفض
                  </Button>
                </div>
              ),
            },
          ]}
        />
      ) : null}
    </Card>
  );
}
