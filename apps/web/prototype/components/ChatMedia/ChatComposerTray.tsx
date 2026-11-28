import { AlertCircle, Check, Play, RotateCw, X } from 'lucide-react'
import { formatBytes, formatDuration, type PreparedChatFile } from '../../lib/chatMedia'
import './ChatMedia.css'

export type PendingMedia = {
  /** مفتاح محلي ثابت — معرّف المرفق لا يُعرف حتى تصدر التذكرة. */
  localId: string
  prepared: PreparedChatFile
  status: 'uploading' | 'ready' | 'error'
  progress: number
  attachmentId?: string
  error?: string
}

type Props = {
  items: PendingMedia[]
  onRemove: (localId: string) => void
  onRetry: (localId: string) => void
  disabled?: boolean
}

/**
 * درج الوسائط فوق خانة الكتابة: معاينة كل ملف مع تقدّم رفعه.
 *
 * الرفع يبدأ لحظة الاختيار لا لحظة الإرسال، فحين ينتهي المستخدم من كتابة
 * التعليق يكون المقطع قد وصل غالباً — والإرسال نفسه فوري.
 */
export function ChatComposerTray({ items, onRemove, onRetry, disabled }: Props) {
  if (!items.length) return null
  return (
    <ul className="chat-tray" aria-label="الوسائط المرفقة">
      {items.map((item) => {
        const { prepared } = item
        const percent = Math.round(item.progress * 100)
        const label = `${prepared.kind === 'VIDEO' ? 'مقطع' : 'صورة'} ${prepared.fileName}، ${formatBytes(prepared.file.size)}`
        return (
          <li key={item.localId} className={`chat-tray__item is-${item.status}`} title={item.error ?? label}>
            {prepared.previewIsVideo ? (
              <video src={prepared.previewUrl} muted playsInline preload="metadata" tabIndex={-1} />
            ) : (
              <img src={prepared.previewUrl} alt="" draggable={false} />
            )}
            {prepared.kind === 'VIDEO' ? (
              <span className="chat-tray__badge">
                <Play size={10} fill="currentColor" aria-hidden />
                {prepared.durationMs ? formatDuration(prepared.durationMs) : 'مقطع'}
              </span>
            ) : null}

            {item.status === 'uploading' ? (
              <span
                className="chat-tray__progress"
                role="progressbar"
                aria-label={`رفع ${label}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                style={{ ['--progress' as string]: `${percent * 3.6}deg` }}
              >
                <span>{percent}%</span>
              </span>
            ) : null}
            {item.status === 'ready' ? (
              <span className="chat-tray__done" aria-label={`${label} جاهز`}>
                <Check size={12} strokeWidth={3} aria-hidden />
              </span>
            ) : null}
            {item.status === 'error' ? (
              <button
                type="button"
                className="chat-tray__retry"
                onClick={() => onRetry(item.localId)}
                disabled={disabled}
                aria-label={`إعادة رفع ${prepared.fileName}: ${item.error ?? 'تعذّر الرفع'}`}
              >
                <AlertCircle size={16} aria-hidden />
                <RotateCw size={14} aria-hidden />
              </button>
            ) : null}

            <button
              type="button"
              className="chat-tray__remove"
              onClick={() => onRemove(item.localId)}
              disabled={disabled}
              aria-label={`إزالة ${prepared.fileName}`}
            >
              <X size={13} strokeWidth={2.6} aria-hidden />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
