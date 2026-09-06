import { useCallback, useEffect, useState } from 'react'
import * as tus from 'tus-js-client'
import {
  backendDelete,
  backendErrorMessage,
  backendGet,
  backendPost,
} from '../../lib/backendClient'

type Ticket = {
  uploadId: string
  videoId: string
  libraryId: string
  endpoint: string
  signature: string
  expirationTime: number
}

type Upload = {
  id: string
  fileName: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  reviewNote: string | null
  sizeMb: number | null
}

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
  const [uploads, setUploads] = useState<Upload[]>([])
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setUploads(
        await backendGet<Upload[]>(`/lesson-videos/mine?lessonId=${lessonId}`),
      )
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر جلب حالة المقاطع'))
    }
  }, [lessonId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function handleFile(file: File) {
    setError(null)
    setProgress(0)
    let ticket: Ticket
    try {
      ticket = await backendPost<Ticket>('/lesson-videos/upload', {
        lessonId,
        fileName: file.name,
        sizeBytes: file.size,
      })
    } catch (err) {
      setProgress(null)
      setError(backendErrorMessage(err, 'تعذّرت تهيئة الرفع'))
      return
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
        setProgress(Math.round((sent / total) * 100))
      },
      onError(err) {
        setProgress(null)
        setError(err.message)
        // رفعة لم تكتمل تشغل مقعداً من السقف — نحرّرها فوراً.
        void backendDelete(`/lesson-videos/${ticket.uploadId}`).catch(() => {})
      },
      onSuccess() {
        setProgress(null)
        void backendPost(`/lesson-videos/${ticket.uploadId}/complete`, {})
          .catch((err: unknown) => {
            setError(backendErrorMessage(err, 'تعذّر تأكيد اكتمال الرفع'))
          })
          .finally(() => {
            void refresh()
          })
      },
    })
    upload.start()
  }

  const pending = uploads.find((item) => item.status === 'PENDING')
  const rejected = uploads.find((item) => item.status === 'REJECTED')
  const approved = uploads.find((item) => item.status === 'APPROVED')

  return (
    <div className="lesson-video-uploader">
      {progress !== null ? (
        <p className="lesson-video-uploader__progress" role="status">
          جارٍ الرفع… {progress}%
        </p>
      ) : pending ? (
        <p className="lesson-video-uploader__badge" role="status">
          المقطع «{pending.fileName}» قيد مراجعة الإدارة — لا يراه الطلاب قبل
          الموافقة.
        </p>
      ) : (
        <label className="etra-btn etra-btn--ghost etra-btn--sm">
          تعذّر عليّ يوتيوب — أرفع المقطع عبر المنصة
          <input
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void handleFile(file)
            }}
          />
        </label>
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
  )
}
