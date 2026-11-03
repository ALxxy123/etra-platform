import { useState } from "react";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { TextAreaField } from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { Table } from "../components/Table/Table";
import {
  backendErrorMessage,
  backendGet,
  backendPost,
} from "../lib/backendClient";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import "./admin-tables.css";

type PendingUpload = {
  id: string;
  fileName: string;
  sizeMb: number | null;
  durationSeconds: number;
  createdAt: string;
  uploadedBy: { id: string; fullName: string | null; email: string };
  lesson: {
    id: string;
    title: string;
    module: { course: { id: string; title: string } };
  };
};

const NO_UPLOADS: PendingUpload[] = [];

function duration(seconds: number): string {
  if (!seconds) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${formatArNumber(m)}:${String(s).padStart(2, "0")}`;
}

/**
 * طابور مراجعة المقاطع المرفوعة عبر المنصة.
 *
 * المقطع لا يُكتب في الدرس إلا من `approve`، فهذه الشاشة هي السطح الوحيد الذي
 * يظهر منه مقطعٌ مرفوعٌ لأي طالب.
 *
 * والرفض **يحذف الملف نهائياً** من مكتبة الفيديو، وهذا مقصود: المرفوض يبقى
 * يُدفَع عنه ما دام موجوداً. لذلك يطلب سبباً مكتوباً — وهو نفسه ما يصل المرشد،
 * فيعرف ما يصلحه بدل أن يعيد الرفع على عمياء.
 */
export function AdminLessonVideos() {
  const pending = useBackendResource<PendingUpload[]>({
    path: "/lesson-videos/admin/pending",
    initial: NO_UPLOADS,
    isEmpty: (value) => value.length === 0,
    errorMessage: "تعذّر جلب المقاطع المنتظرة.",
  });
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function preview(id: string) {
    setError(null);
    try {
      const { url } = await backendGet<{ url: string }>(
        `/lesson-videos/admin/${id}/preview`,
      );
      setPreviewUrl(url);
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر تجهيز المعاينة."));
    }
  }

  async function approve(id: string) {
    setBusyId(id);
    setError(null);
    try {
      await backendPost(`/lesson-videos/admin/${id}/approve`, {});
      setPreviewUrl(null);
      pending.retry();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر اعتماد المقطع."));
    } finally {
      setBusyId(null);
    }
  }

  async function reject(id: string) {
    if (note.trim().length < 3) {
      setError("اكتب سبب الرفض — يصل المرشد نصّاً كما كتبته.");
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      await backendPost(`/lesson-videos/admin/${id}/reject`, {
        note: note.trim(),
      });
      setRejecting(null);
      setNote("");
      setPreviewUrl(null);
      pending.retry();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر رفض المقطع."));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Container>
      <PageHeader
        title="مقاطع بانتظار المراجعة"
        subtitle="مقاطع رفعها المرشدون عبر المنصة بدل يوتيوب. لا تظهر لأي طالب قبل اعتمادك."
      />

      {error ? (
        <p
          className="etra-small"
          role="alert"
          style={{ fontWeight: 700, marginBottom: 12 }}
        >
          {error}
        </p>
      ) : null}

      {previewUrl ? (
        <Card style={{ marginBottom: 16 }}>
          <iframe
            src={previewUrl}
            title="معاينة المقطع"
            style={{ width: "100%", aspectRatio: "16 / 9", border: 0 }}
            allow="encrypted-media; fullscreen"
            allowFullScreen
          />
        </Card>
      ) : null}

      <DashboardResourceState
        state={pending}
        emptyTitle="لا مقاطع تنتظر المراجعة"
        emptyDescription="كل ما رُفع عبر المنصة بُتّ فيه."
        onRetry={pending.retry}
      >
        {(rows) => (
          <Table
            rows={rows}
            rowKey={(row) => row.id}
            columns={[
              {
                key: "course",
                header: "المعسكر",
                render: (row) => row.lesson.module.course.title,
              },
              {
                key: "lesson",
                header: "الدرس",
                render: (row) => row.lesson.title,
              },
              {
                key: "mentor",
                header: "المرشد",
                render: (row) =>
                  row.uploadedBy.fullName ?? row.uploadedBy.email,
              },
              {
                key: "size",
                header: "الحجم",
                render: (row) =>
                  row.sizeMb ? `${formatArNumber(row.sizeMb)} م.ب` : "—",
              },
              {
                key: "duration",
                header: "المدة",
                render: (row) => duration(row.durationSeconds),
              },
              {
                key: "actions",
                header: "إجراء",
                render: (row) => (
                  <div style={{ display: "flex", gap: 8 }}>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void preview(row.id)}
                    >
                      معاينة
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={busyId === row.id}
                      onClick={() => void approve(row.id)}
                    >
                      اعتماد
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busyId === row.id}
                      onClick={() => {
                        setRejecting(row.id);
                        setNote("");
                      }}
                    >
                      رفض
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </DashboardResourceState>

      {rejecting ? (
        <Card style={{ marginTop: 16, display: "grid", gap: 12 }}>
          <p className="etra-small" style={{ fontWeight: 700 }}>
            الرفض يحذف الملف نهائياً من مكتبة الفيديو، ولا يمكن التراجع عنه.
          </p>
          <TextAreaField
            id="reject-note"
            label="سبب الرفض (يصل المرشد)"
            rows={3}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <Button
              variant="primary"
              disabled={busyId === rejecting}
              onClick={() => void reject(rejecting)}
            >
              تأكيد الرفض والحذف
            </Button>
            <Button variant="ghost" onClick={() => setRejecting(null)}>
              إلغاء
            </Button>
          </div>
        </Card>
      ) : null}
    </Container>
  );
}
