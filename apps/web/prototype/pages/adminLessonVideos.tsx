import { useState } from "react";
import { Activity, Clock, Database, HardDrive, ServerCog, TriangleAlert } from "lucide-react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import {
  EtraVideoPlayer,
  type PlaybackSession,
} from "../components/EtraVideoPlayer/EtraVideoPlayer";
import { TextAreaField } from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { StatCard } from "../components/StatCard/StatCard";
import { Table } from "../components/Table/Table";
import {
  backendErrorMessage,
  backendGet,
  backendPost,
} from "../lib/backendClient";
import { formatArNumber, formatArPercent } from "../lib/formatAr";
import { formatPlayerTime } from "../lib/youtubePlayer";
import { useBackendResource } from "../lib/useBackendResource";
import { AdminPreviewRequests } from "./adminPreviewRequests";
import "./admin-tables.css";

type Provider = "BUNNY" | "CRANL";
type Processing = "UPLOADING" | "UPLOADED" | "QUEUED" | "PROCESSING" | "READY" | "FAILED";
type ReviewStatus = "PENDING" | "APPROVED" | "REJECTED" | "REPLACED";

type VideoRow = {
  id: string;
  provider?: Provider;
  fileName: string;
  status?: ReviewStatus;
  reviewNote?: string | null;
  sizeMb: number | null;
  outputSizeMb?: number | null;
  durationSeconds: number;
  processingStatus?: Processing | null;
  processingProgress?: number | null;
  processingAttempts?: number;
  processingErrorCode?: string | null;
  processingError?: string | null;
  renditions?: { name: string }[] | null;
  createdAt: string;
  uploadedBy: { id: string; fullName: string | null; email: string };
  lesson: {
    id: string;
    title: string;
    module: { course: { id: string; title: string } };
  };
};

type VideoPage = { rows: VideoRow[]; total: number; page: number; pageSize: number };

type Stats = {
  storage: { videos: number; originalsMb: number; renditionsMb: number };
  last30Days: {
    uploadSuccessRate: number | null;
    transcodeFailureRate: number | null;
    avgProcessingMs: number | null;
    attempts: { succeeded: number; failed: number; abandoned: number };
  };
  queue: { depth: number; oldestQueuedAt: string | null; stuck: number };
  cleanupFailures: number;
};

type Health = {
  uploadProvider: Provider;
  processingMode: "hls" | "direct";
  storage: { configured: boolean; reachable: boolean; error: string | null };
  bunny: { configured: boolean };
  workers: { online: number };
};

type Preview = { kind: "embed"; url: string } | { kind: "player"; session: PlaybackSession };

const NO_ROWS: VideoRow[] = [];
const NO_PAGE: VideoPage = { rows: [], total: 0, page: 1, pageSize: 50 };

const PROCESSING_LABEL: Record<Processing, string> = {
  UPLOADING: "قيد الرفع",
  UPLOADED: "وصل — يُفحص",
  QUEUED: "في الطابور",
  PROCESSING: "قيد المعالجة",
  READY: "جاهز",
  FAILED: "فشلت المعالجة",
};

const STATUS_LABEL: Record<ReviewStatus, string> = {
  PENDING: "بانتظار المراجعة",
  APPROVED: "معتمد",
  REJECTED: "مرفوض",
  REPLACED: "مستبدَل",
};

/** مدةٌ كما يعرضها المشغّل (‎41:00) — أرقام الدقائق والثواني من نظامٍ واحد واتجاهٍ واحد. */
function duration(seconds: number) {
  if (!seconds) return "—";
  return <span dir="ltr">{formatPlayerTime(seconds)}</span>;
}

/** هل يُعتمد الآن؟ Bunny يُفحص عند المزوّد؛ CranL بعد أن يجهز في العامل. */
function approvable(row: VideoRow): boolean {
  return row.provider !== "CRANL" || row.processingStatus === "READY";
}

function ProcessingBadge({ row }: { row: VideoRow }) {
  if (row.provider !== "CRANL" || !row.processingStatus) return <Badge tone="gray">Bunny</Badge>;
  const tone =
    row.processingStatus === "READY"
      ? "success"
      : row.processingStatus === "FAILED"
        ? "error"
        : row.processingStatus === "PROCESSING"
          ? "info"
          : "warning";
  return (
    <Badge tone={tone} title={row.processingError ?? undefined}>
      {PROCESSING_LABEL[row.processingStatus]}
      {row.processingStatus === "PROCESSING" && row.processingProgress != null
        ? ` ${formatArNumber(row.processingProgress)}٪`
        : ""}
    </Badge>
  );
}

/**
 * مقاطع الدروس المرفوعة عبر المنصة: المراجعة، والحالة، والمراقبة.
 *
 * المقطع لا يُكتب في الدرس إلا من `approve`، فهذه الشاشة هي السطح الوحيد الذي
 * يظهر منه مقطعٌ مرفوعٌ لأي طالب. ومقطع CranL لا يُعتمد قبل أن ينهي العامل
 * معالجته ويفحص مخرجاته — زرّ الاعتماد معطّل حتى ذلك.
 *
 * والرفض **يحذف الملف نهائياً** من التخزين، وهذا مقصود: المرفوض يبقى يُدفَع
 * عنه ما دام موجوداً. لذلك يطلب سبباً مكتوباً — وهو نفسه ما يصل المرشد.
 */
export function AdminLessonVideos() {
  const [tab, setTab] = useState<"pending" | "all">("pending");
  const [filter, setFilter] = useState<{ provider?: Provider; processing?: Processing; status?: ReviewStatus }>({});
  const query = new URLSearchParams(
    Object.entries(filter).flatMap(([key, value]) => (value ? [[key, value]] : [])),
  ).toString();

  const pending = useBackendResource<VideoRow[]>({
    path: "/lesson-videos/admin/pending",
    initial: NO_ROWS,
    isEmpty: (value) => value.length === 0,
    errorMessage: "تعذّر جلب المقاطع المنتظرة.",
  });
  const all = useBackendResource<VideoPage>({
    path: tab === "all" ? `/lesson-videos/admin/videos${query ? `?${query}` : ""}` : null,
    initial: NO_PAGE,
    isEmpty: (value) => value.rows.length === 0,
    errorMessage: "تعذّر جلب المقاطع.",
  });
  const stats = useBackendResource<Stats | null>({
    path: "/lesson-videos/admin/stats",
    initial: null,
    isEmpty: (value) => value === null,
    errorMessage: "تعذّر جلب الإحصاءات.",
  });
  const health = useBackendResource<Health | null>({
    path: "/lesson-videos/admin/health",
    initial: null,
    isEmpty: (value) => value === null,
    errorMessage: "تعذّر فحص جاهزية المنظومة.",
  });

  const [preview, setPreview] = useState<Preview | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = () => {
    pending.retry();
    all.retry();
    stats.retry();
  };

  async function openPreview(id: string) {
    setError(null);
    try {
      setPreview(await backendGet<Preview>(`/lesson-videos/admin/${id}/preview`));
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر تجهيز المعاينة."));
    }
  }

  async function act(id: string, path: string, body: object, fallback: string) {
    setBusyId(id);
    setError(null);
    try {
      await backendPost(`/lesson-videos/admin/${id}/${path}`, body);
      setPreview(null);
      reload();
      return true;
    } catch (err) {
      setError(backendErrorMessage(err, fallback));
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function reject(id: string) {
    if (note.trim().length < 3) {
      setError("اكتب سبب الرفض — يصل المرشد نصّاً كما كتبته.");
      return;
    }
    if (await act(id, "reject", { note: note.trim() }, "تعذّر رفض المقطع.")) {
      setRejecting(null);
      setNote("");
    }
  }

  const actions = (row: VideoRow) => (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {approvable(row) ? (
        <Button variant="ghost" size="sm" onClick={() => void openPreview(row.id)}>
          معاينة
        </Button>
      ) : null}
      {row.status === undefined || row.status === "PENDING" ? (
        <>
          <Button
            variant="primary"
            size="sm"
            disabled={busyId === row.id || !approvable(row)}
            title={approvable(row) ? undefined : "يُعتمد بعد انتهاء المعالجة"}
            onClick={() => void act(row.id, "approve", {}, "تعذّر اعتماد المقطع.")}
          >
            اعتماد
          </Button>
          {row.processingStatus === "FAILED" ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={busyId === row.id}
              onClick={() => void act(row.id, "retry-processing", {}, "تعذّرت إعادة المعالجة.")}
            >
              إعادة المعالجة
            </Button>
          ) : null}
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
        </>
      ) : null}
    </div>
  );

  const columns = [
    { key: "course", header: "المعسكر", render: (row: VideoRow) => row.lesson.module.course.title },
    { key: "lesson", header: "الدرس", render: (row: VideoRow) => row.lesson.title },
    {
      key: "mentor",
      header: "المرشد",
      render: (row: VideoRow) => row.uploadedBy.fullName ?? row.uploadedBy.email,
    },
    { key: "state", header: "الحالة", render: (row: VideoRow) => <ProcessingBadge row={row} /> },
    {
      key: "size",
      header: "الحجم",
      render: (row: VideoRow) => (row.sizeMb ? `${formatArNumber(row.sizeMb)} م.ب` : "—"),
    },
    { key: "duration", header: "المدة", render: (row: VideoRow) => duration(row.durationSeconds) },
    {
      key: "renditions",
      header: "الجودات",
      render: (row: VideoRow) => row.renditions?.map((r) => r.name).join("، ") || "—",
    },
    { key: "actions", header: "إجراء", render: actions },
  ];

  const s = stats.data;
  const h = health.data;

  return (
    <Container>
      <PageHeader
        title="مقاطع الدروس"
        subtitle="مقاطع رفعها المرشدون عبر المنصة بدل يوتيوب. لا تظهر لأي طالب قبل اعتمادك."
      />

      <AdminPreviewRequests />

      {h ? (
        <div className="admin-flag-row" style={{ marginBottom: 12 }} aria-label="جاهزية منظومة المقاطع">
          <Badge tone="brand">رفع جديد: {h.uploadProvider === "CRANL" ? "CranL Storage" : "Bunny"}</Badge>
          {h.uploadProvider === "CRANL" ? (
            <>
              <Badge tone={h.storage.reachable ? "success" : "error"}>
                التخزين: {h.storage.configured ? (h.storage.reachable ? "متصل" : `لا يستجيب${h.storage.error ? ` (${h.storage.error})` : ""}`) : "غير مهيّأ"}
              </Badge>
              <Badge tone={h.processingMode === "direct" ? "gray" : h.workers.online > 0 ? "success" : "warning"}>
                {h.processingMode === "direct"
                  ? "تشغيل مباشر (بلا معالجة)"
                  : h.workers.online > 0
                    ? `عامل المعالجة: ${formatArNumber(h.workers.online)} يعمل`
                    : "عامل المعالجة متوقّف — الرفعات تنتظر"}
              </Badge>
            </>
          ) : null}
        </div>
      ) : null}

      {s ? (
        <div className="admin-stat-grid">
          <StatCard icon={<Clock size={20} aria-hidden />} label="في طابور المعالجة" value={formatArNumber(s.queue.depth)} />
          <StatCard
            icon={<TriangleAlert size={20} aria-hidden />}
            label="مهام عالقة"
            value={formatArNumber(s.queue.stuck)}
          />
          <StatCard
            icon={<Activity size={20} aria-hidden />}
            label="فشل المعالجة (٣٠ يوماً)"
            value={s.last30Days.transcodeFailureRate === null ? "—" : formatArPercent(s.last30Days.transcodeFailureRate * 100)}
          />
          <StatCard
            icon={<ServerCog size={20} aria-hidden />}
            label="متوسط مدة المعالجة"
            value={
              s.last30Days.avgProcessingMs === null
                ? "—"
                : `${formatArNumber(Math.round(s.last30Days.avgProcessingMs / 60000))} د`
            }
          />
          <StatCard
            icon={<HardDrive size={20} aria-hidden />}
            label="مساحة CranL المستعملة"
            value={`${formatArNumber((s.storage.originalsMb + s.storage.renditionsMb) / 1024, { maximumFractionDigits: 1 })} غ.ب`}
          />
          <StatCard
            icon={<Database size={20} aria-hidden />}
            label="نجاح الرفع (٣٠ يوماً)"
            value={s.last30Days.uploadSuccessRate === null ? "—" : formatArPercent(s.last30Days.uploadSuccessRate * 100)}
          />
        </div>
      ) : null}

      {error ? (
        <p className="etra-small" role="alert" style={{ fontWeight: 700, marginBottom: 12 }}>
          {error}
        </p>
      ) : null}

      {preview ? (
        <Card style={{ marginBottom: 16, display: "grid", gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong>معاينة</strong>
            <Button variant="ghost" size="sm" onClick={() => setPreview(null)}>
              إغلاق
            </Button>
          </div>
          {preview.kind === "embed" ? (
            <iframe
              src={preview.url}
              title="معاينة المقطع"
              style={{ width: "100%", aspectRatio: "16 / 9", border: 0 }}
              allow="encrypted-media; fullscreen"
              allowFullScreen
            />
          ) : (
            <EtraVideoPlayer key={preview.session.src} loadSession={async () => preview.session} title="معاينة المقطع" />
          )}
        </Card>
      ) : null}

      <div className="admin-filter-row" role="tablist" style={{ marginBottom: 12 }}>
        <Button variant={tab === "pending" ? "primary" : "ghost"} size="sm" role="tab" aria-selected={tab === "pending"} onClick={() => setTab("pending")}>
          بانتظار المراجعة
        </Button>
        <Button variant={tab === "all" ? "primary" : "ghost"} size="sm" role="tab" aria-selected={tab === "all"} onClick={() => setTab("all")}>
          كل المقاطع
        </Button>
        {tab === "all" ? (
          <>
            <select
              aria-label="المزوّد"
              value={filter.provider ?? ""}
              onChange={(event) => setFilter((f) => ({ ...f, provider: (event.target.value || undefined) as Provider | undefined }))}
            >
              <option value="">كل المزوّدين</option>
              <option value="CRANL">CranL</option>
              <option value="BUNNY">Bunny (قديم)</option>
            </select>
            <select
              aria-label="حالة المعالجة"
              value={filter.processing ?? ""}
              onChange={(event) => setFilter((f) => ({ ...f, processing: (event.target.value || undefined) as Processing | undefined }))}
            >
              <option value="">كل حالات المعالجة</option>
              {Object.entries(PROCESSING_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label="قرار المراجعة"
              value={filter.status ?? ""}
              onChange={(event) => setFilter((f) => ({ ...f, status: (event.target.value || undefined) as ReviewStatus | undefined }))}
            >
              <option value="">كل القرارات</option>
              {Object.entries(STATUS_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </>
        ) : null}
      </div>

      {tab === "pending" ? (
        <DashboardResourceState
          state={pending}
          emptyTitle="لا مقاطع تنتظر المراجعة"
          emptyDescription="كل ما رُفع عبر المنصة بُتّ فيه."
          onRetry={pending.retry}
        >
          {(rows) => <Table rows={rows} rowKey={(row) => row.id} columns={columns} />}
        </DashboardResourceState>
      ) : (
        <DashboardResourceState
          state={all}
          emptyTitle="لا مقاطع بهذه المعايير"
          emptyDescription="غيّر المرشّحات أو انتظر رفعات جديدة."
          onRetry={all.retry}
        >
          {(page) => (
            <>
              <Table
                rows={page.rows}
                rowKey={(row) => row.id}
                columns={[
                  ...columns.slice(0, 3),
                  {
                    key: "review",
                    header: "القرار",
                    render: (row: VideoRow) => (row.status ? STATUS_LABEL[row.status] : "—"),
                  },
                  ...columns.slice(3),
                ]}
              />
              <p className="etra-small">
                {formatArNumber(page.rows.length)} من {formatArNumber(page.total)} مقطع
              </p>
            </>
          )}
        </DashboardResourceState>
      )}

      {rejecting ? (
        <Card style={{ marginTop: 16, display: "grid", gap: 12 }}>
          <p className="etra-small" style={{ fontWeight: 700 }}>
            الرفض يحذف الملف نهائياً من التخزين، ولا يمكن التراجع عنه.
          </p>
          <TextAreaField
            id="reject-note"
            label="سبب الرفض (يصل المرشد)"
            rows={3}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="primary" disabled={busyId === rejecting} onClick={() => void reject(rejecting)}>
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
