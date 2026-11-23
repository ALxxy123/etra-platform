import { useCallback, useEffect, useRef, useState } from "react";
import * as tus from "tus-js-client";
import {
  backendDelete,
  backendErrorMessage,
  backendGet,
  backendPost,
} from "../../lib/backendClient";
import {
  MultipartUploader,
  fileFingerprint,
  forgetResume,
  formatBytes,
  formatEta,
  resumeRequestId,
  type UploadProgress,
} from "../../lib/multipartUpload";
import {
  EtraVideoPlayer,
  type PlaybackSession,
} from "../EtraVideoPlayer/EtraVideoPlayer";
import "./LessonVideoUploader.css";
import { ThumbnailEditor } from "./ThumbnailEditor";

type Ticket = {
  uploadId: string;
  videoId: string;
  libraryId: string;
  endpoint: string;
  signature: string;
  expirationTime: number;
};

type CranlTicket = {
  uploadId: string;
  provider: "CRANL";
  partSize: number;
  partCount: number;
  concurrency: number;
};

type ProcessingStatus =
  | "UPLOADING"
  | "UPLOADED"
  | "QUEUED"
  | "PROCESSING"
  | "READY"
  | "FAILED";

type Upload = {
  id: string;
  provider?: "BUNNY" | "CRANL";
  fileName: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewNote: string | null;
  sizeMb: number | null;
  processingStatus?: ProcessingStatus | null;
  processingProgress?: number | null;
  processingErrorCode?: string | null;
  processingError?: string | null;
  partCount?: number | null;
  partSizeBytes?: number | null;
  lastPartBytes?: number | null;
  renditions?: { name: string }[] | null;
  subtitles?: { language: string; label: string }[];
};

/** المقطع المعروض الآن في الدرس ومن رفعه — قد لا يكون من رفعات المستخدم نفسه. */
type CurrentVideo = {
  uploadId: string;
  fileName: string;
  uploadedByName: string;
  byAdmin: boolean;
  mine: boolean;
};

/**
 * `mentor`: المرشد يرفع لدرسه ويراجعه الأدمن. `admin`: الأدمن يرفع نيابةً عن
 * المرشد — رفعته تُعتمد ذاتياً بعد المعالجة ويصل المرشدَ إشعار.
 */
export type UploaderMode = "mentor" | "admin";

type Availability = {
  enabled: boolean;
  provider?: "BUNNY" | "CRANL";
  processingMode?: "hls" | "direct" | null;
  maxUploadMb: number;
  quota: number | null;
  used: number;
};

/**
 * رفع مقطع الدرس عبر المنصة — **بديل يوتيوب لا نظيره**.
 *
 * يوتيوب لا يكلّف إترا شيئاً، وكل مقطع هنا يكلّف تخزيناً وترميزاً وحزمة. لذلك
 * الزرّ ثانويّ ونصّه يقول متى يُستعمل، ولا يظهر إلا تحت حقل يوتيوب.
 *
 * المزوّد يختاره الخادم (`availability.provider`): Bunny برفع TUS، أو CranL
 * برفعٍ متعدّد الأجزاء قابل للاستكمال ثم معالجة إلى جودات متعددة. في الحالتين
 * الملف يذهب من المتصفّح إلى التخزين مباشرة، ولا يعبره مفتاحٌ.
 */
export function LessonVideoUploader({
  lessonId,
  mode = "mentor",
  onBehalfOf = null,
  onChange,
}: {
  lessonId: string;
  mode?: UploaderMode;
  /** اسم المرشد الذي يُرفع عنه — في وضع الأدمن وحده. */
  onBehalfOf?: string | null;
  /** يُنادى حين تتغيّر حالة رفعات الدرس (اكتمال، اعتماد، إلغاء). */
  onChange?: () => void;
}) {
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [limits, setLimits] = useState<Availability | null>(null);
  const [current, setCurrent] = useState<CurrentVideo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const signatureRef = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const refresh = useCallback(async () => {
    try {
      const [mine, availability, lessonVideo] = await Promise.all([
        backendGet<Upload[]>(`/lesson-videos/mine?lessonId=${lessonId}`),
        backendGet<Availability>("/lesson-videos/availability"),
        // معلومة مكمّلة: تعذّرها لا يحجب الرفع.
        backendGet<{ current: CurrentVideo | null }>(
          `/lesson-videos/lessons/${lessonId}/current`,
        ).catch(() => ({ current: null })),
      ]);
      setUploads(mine);
      setLimits(availability);
      setCurrent(lessonVideo.current);
      const signature = [
        lessonVideo.current?.uploadId ?? "",
        ...mine.map((u) => `${u.id}:${u.status}:${u.processingStatus ?? ""}`),
      ].join("|");
      if (signatureRef.current !== null && signatureRef.current !== signature)
        onChangeRef.current?.();
      signatureRef.current = signature;
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر جلب حالة المقاطع"));
    }
  }, [lessonId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /*
   * المنصة قد تعمل بيوتيوب وحده بلا حساب بثّ. حينها لا يُعرض زرّ رفعٍ يردّ
   * خطأً — يُقال للمرشد صراحةً إن الطريق يوتيوب.
   */
  if (limits && !limits.enabled) {
    return (
      <p className="lesson-video-uploader__badge">
        {mode === "admin"
          ? "الرفع عبر المنصة غير مفعَّل حالياً — اضبط تخزين المقاطع أولاً."
          : "الرفع عبر المنصة غير مفعَّل — استعمل رابط يوتيوب أعلاه."}
      </p>
    );
  }

  const props: UploaderProps = {
    lessonId,
    uploads,
    limits,
    refresh,
    loadError: error,
    mode,
    onBehalfOf,
    current,
  };
  return limits?.provider === "CRANL" ? <CranlUploader {...props} /> : <BunnyUploader {...props} />;
}

type UploaderProps = {
  lessonId: string;
  uploads: Upload[];
  limits: Availability | null;
  refresh: () => Promise<void>;
  loadError: string | null;
  mode: UploaderMode;
  onBehalfOf: string | null;
  current: CurrentVideo | null;
};

/** نصّ زرّ الرفع بحسب من يرفع. */
function uploadLabel(mode: UploaderMode, onBehalfOf: string | null) {
  if (mode === "admin") return `ارفع المقطع نيابةً عن ${onBehalfOf ?? "المرشد"}`;
  return "تعذّر عليّ يوتيوب — أرفع المقطع عبر المنصة";
}

/**
 * المقطع الذي يعمل في الدرس الآن حين لا يكون من رفعات المستخدم — كي لا يرفع
 * المرشد فوق ما رفعته الإدارة عنه وهو لا يعلم، ولا يستبدل الأدمن مقطع المرشد صامتاً.
 */
function CurrentVideoNote({ current, mode }: { current: CurrentVideo | null; mode: UploaderMode }) {
  if (!current || current.mine) return null;
  return (
    <p className="lvu-current" role="note">
      {mode === "admin" ? (
        <>
          المقطع الحالي «{current.fileName}» رفعه {current.uploadedByName}. رفعك الجديد يستبدله
          فور انتهاء معالجته.
        </>
      ) : current.byAdmin ? (
        <>
          المقطع الحالي «{current.fileName}» رفعته الإدارة نيابةً عنك ويعمل في الدرس. رفعُك
          مقطعاً جديداً يستبدله بعد موافقة الإدارة.
        </>
      ) : (
        <>المقطع الحالي «{current.fileName}» رفعه {current.uploadedByName} ويعمل في الدرس.</>
      )}
    </p>
  );
}

function BunnyUploader({
  lessonId,
  uploads,
  limits,
  refresh,
  loadError,
  mode,
  onBehalfOf,
  current,
}: UploaderProps) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleFile(file: File) {
    setError(null);
    setProgress(0);
    let ticket: Ticket;
    try {
      ticket = await backendPost<Ticket>("/lesson-videos/upload", {
        lessonId,
        fileName: file.name,
        sizeBytes: file.size,
      });
    } catch (err) {
      setProgress(null);
      setError(backendErrorMessage(err, "تعذّرت تهيئة الرفع"));
      return;
    }

    const upload = new tus.Upload(file, {
      endpoint: ticket.endpoint,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: {
        AuthorizationSignature: ticket.signature,
        AuthorizationExpire: String(ticket.expirationTime),
        VideoId: ticket.videoId,
        LibraryId: ticket.libraryId,
      },
      metadata: { filetype: file.type, title: file.name },
      onProgress(sent, total) {
        setProgress(Math.round((sent / total) * 100));
      },
      onError(err) {
        setProgress(null);
        setError(err.message);
        // رفعة لم تكتمل تشغل مقعداً من السقف — نحرّرها فوراً. وإن فشل التحرير
        // فالتحديث يُظهرها «لم تكتمل» بزرَّي إعادة التأكيد والإلغاء.
        void backendDelete(`/lesson-videos/${ticket.uploadId}`)
          .catch(() => {})
          .finally(() => void refresh());
      },
      onSuccess() {
        setProgress(null);
        void confirmUpload(ticket.uploadId);
      },
    });
    upload.start();
  }

  /*
   * تأكيد الاكتمال هو ما ينقل الرفعة إلى طابور الإدارة. فشله يترك سجلاً ناقصاً
   * لا يراه أحد — لا الأدمن في طابوره ولا المرشد في «قيد المراجعة» — فيظنّ
   * المرشد أنه سلّم وينتظر أبداً. لذلك يُعاد النداء بيده، أو يُلغي.
   */
  async function confirmUpload(uploadId: string) {
    setBusy(true);
    setError(null);
    try {
      await backendPost(`/lesson-videos/${uploadId}/complete`, {});
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر تأكيد اكتمال الرفع"));
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  async function cancelUpload(uploadId: string) {
    setBusy(true);
    setError(null);
    try {
      await backendDelete(`/lesson-videos/${uploadId}`);
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر إلغاء الرفعة"));
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  const pending = uploads.find((item) => item.status === "PENDING");
  // `sizeMb` يُكتب من المزوّد عند التأكيد وحده — فراغه يعني رفعةً لم تُؤكَّد.
  const unconfirmed = pending && pending.sizeMb === null ? pending : null;
  const rejected = uploads.find((item) => item.status === "REJECTED");
  const approved = uploads.find((item) => item.status === "APPROVED");
  const quotaFull =
    limits?.quota != null && limits.used >= limits.quota && !pending;
  const shownError = error ?? loadError;

  return (
    <div className="lesson-video-uploader">
      <CurrentVideoNote current={current} mode={mode} />
      {progress !== null ? (
        <p className="lesson-video-uploader__progress" role="status">
          جارٍ الرفع… {progress}%
        </p>
      ) : unconfirmed ? (
        <div className="lesson-video-uploader__badge" role="status">
          <p>
            لم يكتمل تسليم المقطع «{unconfirmed.fileName}» للإدارة — لم يصل
            طابور المراجعة بعد.
          </p>
          <button
            type="button"
            className="etra-btn etra-btn--ghost etra-btn--sm"
            disabled={busy}
            onClick={() => void confirmUpload(unconfirmed.id)}
          >
            إعادة التأكيد
          </button>
          <button
            type="button"
            className="etra-btn etra-btn--ghost etra-btn--sm"
            disabled={busy}
            onClick={() => void cancelUpload(unconfirmed.id)}
          >
            إلغاء الرفعة
          </button>
        </div>
      ) : pending ? (
        <div className="lesson-video-uploader__badge" role="status">
          <p>
            المقطع «{pending.fileName}» قيد مراجعة الإدارة — لا يراه الطلاب قبل
            الموافقة.
          </p>
          <button
            type="button"
            className="etra-btn etra-btn--ghost etra-btn--sm"
            disabled={busy}
            onClick={() => void cancelUpload(pending.id)}
          >
            سحب الرفعة
          </button>
        </div>
      ) : quotaFull ? (
        <p className="lesson-video-uploader__badge">
          بلغت سقف المقاطع المرفوعة ({limits?.used} من {limits?.quota}). احذف
          مقطعاً قديماً أو استعمل رابط يوتيوب.
        </p>
      ) : (
        <>
          <label className="etra-btn etra-btn--ghost etra-btn--sm">
            {uploadLabel(mode, onBehalfOf)}
            <input
              type="file"
              accept="video/mp4,video/webm,video/quicktime"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleFile(file);
              }}
            />
          </label>
          {limits?.quota != null ? (
            <p className="lesson-video-uploader__badge">
              استعملت {limits.used} من {limits.quota} مقاطع · الحدّ{" "}
              {limits.maxUploadMb} م.ب للمقطع
            </p>
          ) : null}
        </>
      )}

      {approved && !pending ? (
        <p className="lesson-video-uploader__badge">
          المقطع «{approved.fileName}» معتمد ويعمل في الدرس.
        </p>
      ) : null}

      {rejected ? (
        <p className="lesson-video-uploader__rejected">
          لم يُعتمد المقطع السابق: {rejected.reviewNote}
        </p>
      ) : null}

      {shownError ? (
        <p className="lesson-video-uploader__error" role="alert">
          {shownError}
        </p>
      ) : null}
    </div>
  );
}

const ACCEPT = "video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.m4v,.webm,.mkv";
const DIRECT_ACCEPT = "video/mp4,video/webm,.mp4,.m4v,.webm";

const PROCESSING_TEXT: Record<ProcessingStatus, string> = {
  UPLOADING: "لم يكتمل الرفع",
  UPLOADED: "وصل الملف — جارٍ التحقّق منه",
  QUEUED: "في طابور المعالجة",
  PROCESSING: "جارٍ تجهيز المقطع بجودات متعددة",
  READY: "جاهز — بانتظار مراجعة الإدارة",
  FAILED: "تعذّرت المعالجة",
};

/**
 * رفع CranL: سحبٌ وإفلات أو اختيار، ثم رفعٌ متعدّد الأجزاء قابل للإيقاف
 * والاستكمال (حتى بعد إغلاق الصفحة: اختيار الملف نفسه يكمل من حيث توقّف)،
 * ثم متابعة المعالجة والمراجعة حتى يصير المقطع في الدرس.
 */
function CranlUploader({
  lessonId,
  uploads,
  limits,
  refresh,
  loadError,
  mode,
  onBehalfOf,
  current,
}: UploaderProps) {
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const uploaderRef = useRef<MultipartUploader | null>(null);
  const uploadIdRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const direct = limits?.processingMode === "direct";

  const pending = uploads.find((item) => item.status === "PENDING");
  const rejected = uploads.find((item) => item.status === "REJECTED");
  const approved = uploads.find((item) => item.status === "APPROVED");
  const active = progress && !["done", "cancelled"].includes(progress.state);
  const quotaFull = limits?.quota != null && limits.used >= limits.quota && !pending;
  const processing =
    pending && ["UPLOADED", "QUEUED", "PROCESSING"].includes(pending.processingStatus ?? "");

  // المعالجة تجري في العامل: نتابعها كل ٥ ثوانٍ ما دامت جارية.
  useEffect(() => {
    if (!processing) return;
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [processing, refresh]);

  // إغلاق الصفحة أثناء الرفع يقطعه — نُنبّه، والاستكمال ممكن بعدها.
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);

  useEffect(() => () => uploaderRef.current?.pause(), []);

  function choose(next: File | undefined) {
    setError(null);
    if (!next) return;
    const extension = next.name.split(".").pop()?.toLowerCase() ?? "";
    const allowed = direct ? ["mp4", "m4v", "webm"] : ["mp4", "m4v", "mov", "webm", "mkv"];
    if (!allowed.includes(extension)) {
      setError(direct ? "الصيغ المقبولة: MP4 أو WebM." : "الصيغ المقبولة: MP4 أو MOV أو M4V أو WebM أو MKV.");
      return;
    }
    if (limits && next.size > limits.maxUploadMb * 1024 * 1024) {
      setError(`حجم الملف (${formatBytes(next.size)}) يتجاوز الحدّ ${limits.maxUploadMb} م.ب.`);
      return;
    }
    setFile(next);
  }

  async function start() {
    if (!file) return;
    setError(null);
    setBusy(true);
    let ticket: CranlTicket;
    try {
      ticket = await backendPost<CranlTicket>("/lesson-videos/upload", {
        lessonId,
        fileName: file.name,
        sizeBytes: file.size,
        contentType: file.type || undefined,
        clientRequestId: resumeRequestId(lessonId, fileFingerprint(file), () => crypto.randomUUID()),
      });
    } catch (err) {
      setBusy(false);
      setError(backendErrorMessage(err, "تعذّرت تهيئة الرفع"));
      return;
    }
    uploadIdRef.current = ticket.uploadId;
    const uploader = new MultipartUploader(
      file,
      ticket,
      {
        partUrls: (id, partNumbers) =>
          backendPost(`/lesson-videos/${id}/parts`, { partNumbers }),
        uploadedParts: (id) => backendGet(`/lesson-videos/${id}/parts`),
        complete: (id) => backendPost(`/lesson-videos/${id}/complete`, {}),
      },
      { onProgress: setProgress },
    );
    uploaderRef.current = uploader;
    setBusy(false);
    await finish(await uploader.start());
  }

  async function finish(state: string) {
    if (state === "done") {
      forgetResume(lessonId);
      setFile(null);
      setProgress(null);
      uploaderRef.current = null;
    }
    if (state === "error") setError(uploaderRef.current?.progress.error ?? "تعذّر الرفع");
    await refresh();
  }

  async function cancel(uploadId: string | null) {
    uploaderRef.current?.cancel();
    uploaderRef.current = null;
    setProgress(null);
    setFile(null);
    forgetResume(lessonId);
    if (!uploadId) return;
    setBusy(true);
    try {
      await backendDelete(`/lesson-videos/${uploadId}`);
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر إلغاء الرفعة"));
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  async function retry(uploadId: string) {
    setBusy(true);
    setError(null);
    try {
      await backendPost(`/lesson-videos/${uploadId}/retry-processing`, {});
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّرت إعادة المعالجة"));
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  async function verify(uploadId: string) {
    setBusy(true);
    setError(null);
    try {
      await backendPost(`/lesson-videos/${uploadId}/complete`, {});
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر التحقّق من الملف — أعد المحاولة"));
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  const shownError = error ?? loadError;
  const percent = progress ? Math.floor((progress.uploadedBytes / Math.max(1, progress.totalBytes)) * 100) : 0;

  return (
    <div className="lesson-video-uploader lesson-video-uploader--cranl">
      <CurrentVideoNote current={current} mode={mode} />
      {progress && active ? (
        <div className="lvu-progress" role="status" aria-live="polite">
          <div className="lvu-progress__head">
            <strong>{file?.name}</strong>
            <span>{percent}%</span>
          </div>
          <div
            className="lvu-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label="تقدّم الرفع"
          >
            <span style={{ width: `${percent}%` }} />
          </div>
          <p className="lvu-meta">
            {progress.state === "offline"
              ? "انقطع الاتصال — سيُستأنف الرفع تلقائياً حين يعود."
              : progress.state === "paused"
                ? "الرفع متوقّف مؤقتاً."
                : progress.state === "completing"
                  ? "اكتمل الرفع — جارٍ التحقّق من الملف…"
                  : progress.state === "preparing"
                    ? "جارٍ التحضير…"
                    : `${formatBytes(progress.uploadedBytes)} من ${formatBytes(progress.totalBytes)} · ${formatBytes(progress.speedBps)}/ث · متبقٍّ ${formatEta(progress.etaSeconds)}`}
          </p>
          <div className="lvu-actions">
            {progress.state === "paused" || progress.state === "error" ? (
              <button
                type="button"
                className="etra-btn etra-btn--primary etra-btn--sm"
                onClick={() => {
                  setError(null);
                  void uploaderRef.current?.resume().then(finish);
                }}
              >
                استئناف
              </button>
            ) : (
              <button
                type="button"
                className="etra-btn etra-btn--ghost etra-btn--sm"
                disabled={progress.state === "completing"}
                onClick={() => uploaderRef.current?.pause()}
              >
                إيقاف مؤقّت
              </button>
            )}
            <button
              type="button"
              className="etra-btn etra-btn--ghost etra-btn--sm"
              disabled={progress.state === "completing"}
              onClick={() => void cancel(uploadIdRef.current)}
            >
              إلغاء
            </button>
          </div>
        </div>
      ) : pending && pending.processingStatus === "UPLOADING" ? (
        <div className="lvu-status lvu-status--warn" role="status">
          <p>
            رفع «{pending.fileName}» لم يكتمل. اختر الملف نفسه لاستكماله من حيث توقّف،
            أو ألغِه.
          </p>
          <div className="lvu-actions">
            <button type="button" className="etra-btn etra-btn--primary etra-btn--sm" onClick={() => inputRef.current?.click()}>
              اختيار الملف لاستكماله
            </button>
            <button type="button" className="etra-btn etra-btn--ghost etra-btn--sm" disabled={busy} onClick={() => void cancel(pending.id)}>
              إلغاء الرفعة
            </button>
          </div>
        </div>
      ) : pending ? (
        <ProcessingStatusCard
          upload={pending}
          admin={mode === "admin"}
          busy={busy}
          onPreview={() => setPreview(pending.id)}
          onRetry={() => void retry(pending.id)}
          onVerify={() => void verify(pending.id)}
          onCancel={() => void cancel(pending.id)}
          refresh={refresh}
        />
      ) : quotaFull ? (
        <p className="lesson-video-uploader__badge">
          بلغت سقف المقاطع المرفوعة ({limits?.used} من {limits?.quota}). احذف مقطعاً قديماً أو استعمل رابط يوتيوب.
        </p>
      ) : null}

      {!active && (!pending || pending.processingStatus === "UPLOADING") && !quotaFull ? (
        <div
          className={`lvu-drop${dragging ? " lvu-drop--over" : ""}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            choose(event.dataTransfer.files?.[0]);
          }}
        >
          {file ? (
            <div className="lvu-file">
              <div>
                <strong>{file.name}</strong>
                <span>{formatBytes(file.size)}</span>
              </div>
              <div className="lvu-actions">
                <button type="button" className="etra-btn etra-btn--primary etra-btn--sm" disabled={busy} onClick={() => void start()}>
                  {pending?.processingStatus === "UPLOADING" ? "استكمال الرفع" : "ابدأ الرفع"}
                </button>
                <button type="button" className="etra-btn etra-btn--ghost etra-btn--sm" onClick={() => setFile(null)}>
                  تغيير الملف
                </button>
              </div>
            </div>
          ) : (
            <label className="lvu-drop__label">
              <span className="lvu-drop__title">{uploadLabel(mode, onBehalfOf)}</span>
              <span className="lvu-drop__hint">
                اسحب الملف هنا أو اضغط للاختيار · {direct ? "MP4 أو WebM" : "MP4 أو MOV أو WebM أو MKV"} · حتى{" "}
                {limits?.maxUploadMb ?? 0} م.ب
              </span>
              {mode === "admin" ? (
                <span className="lvu-drop__hint">
                  يُعتمد تلقائياً بعد المعالجة ويُبلَّغ المرشد، ولا يُحسب على سقف رفعاته.
                </span>
              ) : null}
              <input
                ref={inputRef}
                type="file"
                accept={direct ? DIRECT_ACCEPT : ACCEPT}
                hidden
                onChange={(event) => {
                  choose(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </label>
          )}
        </div>
      ) : null}

      {limits?.quota != null && !active ? (
        <p className="lesson-video-uploader__badge">
          استعملت {limits.used} من {limits.quota} مقاطع · الحدّ {limits.maxUploadMb} م.ب للمقطع
        </p>
      ) : null}

      {approved && !pending ? (
        <div className="lvu-status lvu-status--ok">
          <p>المقطع «{approved.fileName}» معتمد ويعمل في الدرس.</p>
          {approved.provider === "CRANL" ? (
            <>
              <button type="button" className="etra-btn etra-btn--ghost etra-btn--sm" onClick={() => setPreview(approved.id)}>
                معاينة
              </button>
              <SubtitlesEditor upload={approved} refresh={refresh} />
              <ThumbnailEditor uploadId={approved.id} refresh={refresh} />
            </>
          ) : null}
        </div>
      ) : null}

      {rejected ? (
        <p className="lesson-video-uploader__rejected">
          لم يُعتمد المقطع السابق: {rejected.reviewNote}
        </p>
      ) : null}

      {shownError ? (
        <p className="lesson-video-uploader__error" role="alert">
          {shownError}
        </p>
      ) : null}

      {preview ? (
        <div className="lvu-preview">
          <div className="lvu-preview__head">
            <strong>معاينة المقطع كما سيراه الطلاب</strong>
            <button type="button" className="etra-btn etra-btn--ghost etra-btn--sm" onClick={() => setPreview(null)}>
              إغلاق
            </button>
          </div>
          <EtraVideoPlayer
            key={preview}
            loadSession={() => backendGet<PlaybackSession>(`/lesson-videos/${preview}/preview`)}
            title="معاينة المقطع"
          />
        </div>
      ) : null}
    </div>
  );
}

function ProcessingStatusCard({
  upload,
  admin,
  busy,
  onPreview,
  onRetry,
  onVerify,
  onCancel,
  refresh,
}: {
  upload: Upload;
  /** رفعة الأدمن لا تنتظر مراجعة: تُعتمد ذاتياً حين تجهز. */
  admin: boolean;
  busy: boolean;
  onPreview: () => void;
  onRetry: () => void;
  onVerify: () => void;
  onCancel: () => void;
  refresh: () => Promise<void>;
}) {
  const status = upload.processingStatus ?? "QUEUED";
  const failed = status === "FAILED";
  const ready = status === "READY";
  const invalid = upload.processingErrorCode === "INVALID_MEDIA";
  return (
    <div className={`lvu-status${failed ? " lvu-status--error" : ready ? " lvu-status--ok" : ""}`} role="status">
      <p>
        <strong>«{upload.fileName}»</strong> —{" "}
        {admin && ready ? "جاهز — يُنشر في الدرس تلقائياً خلال لحظات" : PROCESSING_TEXT[status]}
        {status === "PROCESSING" && upload.processingProgress != null ? ` (${upload.processingProgress}%)` : ""}
      </p>
      {status === "PROCESSING" || status === "QUEUED" ? (
        <div className="lvu-bar lvu-bar--slim" aria-hidden="true">
          <span style={{ width: `${status === "PROCESSING" ? upload.processingProgress ?? 5 : 3}%` }} />
        </div>
      ) : null}
      {ready ? (
        <p className="lvu-meta">
          {admin ? "رفعتك تُعتمد ذاتياً — لا طابور مراجعة." : "لا يراه الطلاب قبل موافقة الإدارة."}
          {upload.renditions?.length ? ` الجودات: ${upload.renditions.map((r) => r.name).join("، ")}.` : ""}
        </p>
      ) : null}
      {failed ? (
        <p className="lvu-meta">
          {invalid
            ? "الملف تالف أو بصيغة غير مدعومة — ارفع نسخة سليمة."
            : "حدث عطل أثناء المعالجة، وليس بالضرورة في ملفك. يمكنك إعادة المحاولة."}
        </p>
      ) : null}
      <div className="lvu-actions">
        {status === "UPLOADED" ? (
          <button type="button" className="etra-btn etra-btn--primary etra-btn--sm" disabled={busy} onClick={onVerify}>
            إعادة التحقّق من الملف
          </button>
        ) : null}
        {ready ? (
          <button type="button" className="etra-btn etra-btn--primary etra-btn--sm" onClick={onPreview}>
            معاينة
          </button>
        ) : null}
        {failed && !invalid ? (
          <button type="button" className="etra-btn etra-btn--primary etra-btn--sm" disabled={busy} onClick={onRetry}>
            إعادة المعالجة
          </button>
        ) : null}
        <button type="button" className="etra-btn etra-btn--ghost etra-btn--sm" disabled={busy} onClick={onCancel}>
          {failed ? "حذف والرفع من جديد" : "سحب الرفعة"}
        </button>
      </div>
      {ready ? <SubtitlesEditor upload={upload} refresh={refresh} /> : null}
      {ready ? <ThumbnailEditor uploadId={upload.id} refresh={refresh} /> : null}
    </div>
  );
}

const LANGUAGES = [
  { value: "ar", label: "العربية" },
  { value: "en", label: "English" },
];

/** ترجمات WebVTT للمقطع — ترفع مباشرة إلى الحاوية الخاصة، ويعتمدها الخادم بعد قراءة رأسها. */
function SubtitlesEditor({ upload, refresh }: { upload: Upload; refresh: () => Promise<void> }) {
  const [language, setLanguage] = useState("ar");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function add(fileToUpload: File | undefined) {
    if (!fileToUpload) return;
    setMessage(null);
    if (!fileToUpload.name.toLowerCase().endsWith(".vtt")) {
      setMessage("ملف الترجمة يجب أن يكون بصيغة WebVTT ‏(‎.vtt).");
      return;
    }
    const label = LANGUAGES.find((l) => l.value === language)?.label ?? language;
    setBusy(true);
    try {
      const ticket = await backendPost<{ uploadUrl: string; contentType: string }>(
        `/lesson-videos/${upload.id}/subtitles/upload`,
        { language, label, sizeBytes: fileToUpload.size },
      );
      const res = await fetch(ticket.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": ticket.contentType },
        body: fileToUpload,
      });
      if (!res.ok) throw new Error("تعذّر رفع ملف الترجمة");
      await backendPost(`/lesson-videos/${upload.id}/subtitles/finalize`, { language, label });
      setMessage("أُضيفت الترجمة.");
      await refresh();
    } catch (err) {
      setMessage(backendErrorMessage(err, err instanceof Error ? err.message : "تعذّرت إضافة الترجمة"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(lang: string) {
    setBusy(true);
    try {
      await backendDelete(`/lesson-videos/${upload.id}/subtitles/${lang}`);
      await refresh();
    } catch (err) {
      setMessage(backendErrorMessage(err, "تعذّر حذف الترجمة"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lvu-subtitles">
      <span className="lvu-meta">الترجمة (اختياري):</span>
      {upload.subtitles?.map((s) => (
        <span key={s.language} className="lvu-chip">
          {s.label}
          <button type="button" aria-label={`حذف ترجمة ${s.label}`} disabled={busy} onClick={() => void remove(s.language)}>
            ×
          </button>
        </span>
      ))}
      <select value={language} onChange={(event) => setLanguage(event.target.value)} aria-label="لغة الترجمة">
        {LANGUAGES.map((l) => (
          <option key={l.value} value={l.value}>
            {l.label}
          </option>
        ))}
      </select>
      <label className="etra-btn etra-btn--ghost etra-btn--sm">
        إضافة ملف ‎.vtt
        <input type="file" accept=".vtt,text/vtt" hidden disabled={busy} onChange={(event) => void add(event.target.files?.[0])} />
      </label>
      {message ? <span className="lvu-meta">{message}</span> : null}
    </div>
  );
}
