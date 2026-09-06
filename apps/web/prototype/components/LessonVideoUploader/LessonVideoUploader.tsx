import { useCallback, useEffect, useState } from "react";
import * as tus from "tus-js-client";
import {
  backendDelete,
  backendErrorMessage,
  backendGet,
  backendPost,
} from "../../lib/backendClient";

type Ticket = {
  uploadId: string;
  videoId: string;
  libraryId: string;
  endpoint: string;
  signature: string;
  expirationTime: number;
};

type Upload = {
  id: string;
  fileName: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewNote: string | null;
  sizeMb: number | null;
};

type Availability = {
  enabled: boolean;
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
 * والملف يذهب من المتصفّح إلى المزوّد مباشرة عبر TUS: لا يمرّ بخادمنا (فلا حدّ
 * حجم طلبٍ يقطع رفعة جيغابايت)، ولا يعبره مفتاحٌ — التذكرة موقّعة لمقطعٍ واحد
 * وبمهلة.
 */
export function LessonVideoUploader({ lessonId }: { lessonId: string }) {
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [limits, setLimits] = useState<Availability | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [mine, availability] = await Promise.all([
        backendGet<Upload[]>(`/lesson-videos/mine?lessonId=${lessonId}`),
        backendGet<Availability>("/lesson-videos/availability"),
      ]);
      setUploads(mine);
      setLimits(availability);
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر جلب حالة المقاطع"));
    }
  }, [lessonId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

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

  /*
   * المنصة قد تعمل بيوتيوب وحده بلا حساب بثّ. حينها لا يُعرض زرّ رفعٍ يردّ
   * خطأً — يُقال للمرشد صراحةً إن الطريق يوتيوب.
   */
  if (limits && !limits.enabled) {
    return (
      <p className="lesson-video-uploader__badge">
        الرفع عبر المنصة غير مفعَّل — استعمل رابط يوتيوب أعلاه.
      </p>
    );
  }

  return (
    <div className="lesson-video-uploader">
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
            تعذّر عليّ يوتيوب — أرفع المقطع عبر المنصة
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

      {error ? (
        <p className="lesson-video-uploader__error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
