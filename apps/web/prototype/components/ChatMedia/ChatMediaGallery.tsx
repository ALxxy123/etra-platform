import { useState } from 'react'
import { Film, ImageOff, Play, RotateCw } from 'lucide-react'
import type { ChatAttachment } from '../../lib/collaborationApi'
import { formatDuration } from '../../lib/chatMedia'
import './ChatMedia.css'

/** أقصى عدد يُعرض في الشبكة؛ الباقي يظهر «+N» على آخر مربّع ويُرى في العارض. */
const VISIBLE = 4

type Props = {
  attachments: ChatAttachment[]
  onOpen: (index: number) => void
  /** الرابط الموقّع انتهى أو تعذّر — تحديث المحادثة يجدّده. */
  onBroken?: () => void
}

/**
 * وسائط الرسالة داخل الفقاعة — شبكة على طريقة تطبيقات المراسلة.
 *
 * مكان كل صورة محجوز بنسبة أبعادها قبل تحميلها، فلا تقفز المحادثة وهي تقرأ.
 * المقطع يعرض إطاره الأول ومدّته ولا يُحمَّل كاملاً إلا عند فتحه.
 */
export function ChatMediaGallery({ attachments, onOpen, onBroken }: Props) {
  if (!attachments.length) return null
  const single = attachments.length === 1
  const shown = attachments.slice(0, VISIBLE)
  const hidden = attachments.length - shown.length
  const layout = single ? 'one' : attachments.length === 2 ? 'two' : attachments.length === 3 ? 'three' : 'four'

  return (
    <div className={`chat-media-grid chat-media-grid--${layout}`}>
      {shown.map((item, index) => (
        <MediaTile
          key={item.id}
          item={item}
          single={single}
          more={index === shown.length - 1 && hidden > 0 ? hidden : 0}
          onOpen={() => onOpen(index)}
          onBroken={onBroken}
        />
      ))}
    </div>
  )
}

function MediaTile({
  item,
  single,
  more,
  onOpen,
  onBroken,
}: {
  item: ChatAttachment
  single: boolean
  more: number
  onOpen: () => void
  onBroken?: () => void
}) {
  // «غير قابل للتشغيل»: المقطع لم يُرسم إطاره هنا (ترميز HEVC من الآيفون على ويندوز مثلاً)،
  // فيبقى قابلاً للفتح في العارض حيث يُعرض التنزيل بديلاً.
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'unplayable'>('loading')
  // إعادة تركيب العنصر تعيد الطلب — لا يُضاف شيء للرابط فالتوقيع يشمل كل معامِلاته.
  const [attempt, setAttempt] = useState(0)
  const ratio = item.width && item.height ? item.width / item.height : item.kind === 'VIDEO' ? 16 / 9 : 4 / 3
  // صورة طولية جداً أو عرضية جداً تُقصّ ضمن حدود معقولة بدل شريط رفيع.
  const clamped = Math.min(Math.max(ratio, 0.6), 1.9)
  const label = item.kind === 'VIDEO' ? `فتح المقطع ${item.fileName}` : `فتح الصورة ${item.fileName}`

  if (state === 'error') {
    return (
      <button
        type="button"
        className="chat-media-tile chat-media-tile--error"
        style={single ? { aspectRatio: String(clamped) } : undefined}
        onClick={() => {
          setState('loading')
          setAttempt((n) => n + 1)
          onBroken?.()
        }}
      >
        <ImageOff size={22} aria-hidden />
        <span>تعذّر التحميل</span>
        <small>
          <RotateCw size={13} aria-hidden /> إعادة المحاولة
        </small>
      </button>
    )
  }

  return (
    <button
      type="button"
      className={`chat-media-tile${state === 'loading' ? ' is-loading' : ''}${state === 'unplayable' ? ' is-unplayable' : ''}`}
      style={single ? { aspectRatio: String(clamped) } : undefined}
      onClick={onOpen}
      aria-label={more ? `${label} و${more} أخرى` : label}
    >
      {item.kind === 'IMAGE' ? (
        <img
          key={attempt}
          src={item.url}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setState('ready')}
          onError={() => setState('error')}
        />
      ) : (
        <>
          {/* `#t=0.1` يُظهر إطاراً بدل مستطيل أسود في سفاري الذي لا يرسم الإطار الأول. */}
          <video
            key={attempt}
            src={`${item.url}#t=0.1`}
            preload="metadata"
            muted
            playsInline
            tabIndex={-1}
            onLoadedData={() => setState('ready')}
            onLoadedMetadata={() => setState('ready')}
            onError={() => setState('unplayable')}
          />
          {state === 'unplayable' ? (
            <span className="chat-media-tile__unplayable" aria-hidden>
              <Film size={26} />
              <small>{item.fileName}</small>
            </span>
          ) : null}
          <span className="chat-media-tile__play" aria-hidden>
            <Play size={22} fill="currentColor" />
          </span>
          {item.durationMs ? (
            <span className="chat-media-tile__badge">{formatDuration(item.durationMs)}</span>
          ) : null}
        </>
      )}
      {more ? <span className="chat-media-tile__more">+{more}</span> : null}
    </button>
  )
}
