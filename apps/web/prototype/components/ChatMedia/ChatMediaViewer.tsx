import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Download, Film, Play, X } from 'lucide-react'
import type { ChatAttachment } from '../../lib/collaborationApi'
import { formatBytes, formatDuration } from '../../lib/chatMedia'
import { formatArNumber } from '../../lib/formatAr'
import './ChatMedia.css'

type Props = {
  items: ChatAttachment[]
  startIndex: number
  /** سطر تحت العنوان: المرسل ووقت الرسالة. */
  title: string
  subtitle?: string
  onClose: () => void
}

/**
 * عارض الوسائط بملء الشاشة.
 *
 * التنقّل بالأسهم وبالسحب على الجوال، والاتجاه عربي: «التالي» إلى اليسار.
 * Esc يغلق، والتركيز يبقى داخل العارض ثم يعود إلى ما فتحه. المقطع يعمل
 * بأدوات المتصفّح نفسها — ملء الشاشة وسرعة التشغيل وصورة داخل صورة.
 */
export function ChatMediaViewer({ items, startIndex, title, subtitle, onClose }: Props) {
  const [index, setIndex] = useState(() => Math.min(Math.max(startIndex, 0), items.length - 1))
  /** المقاطع التي رفض المتصفّح تشغيلها — يُعرض لها التنزيل بديلاً. */
  const [unplayable, setUnplayable] = useState<ReadonlySet<string>>(() => new Set())
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const item = items[index]
  const many = items.length > 1

  const go = useCallback(
    (delta: number) => setIndex((current) => (current + delta + items.length) % items.length),
    [items.length],
  )

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onCloseRef.current()
        return
      }
      const target = event.target as HTMLElement | null
      // الأسهم داخل مشغّل الفيديو للتقديم والتأخير، لا للتنقّل.
      if (target?.tagName === 'VIDEO') return
      if (event.key === 'ArrowLeft') go(1)
      if (event.key === 'ArrowRight') go(-1)
      if (event.key === 'Tab') trapFocus(event, dialogRef.current)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      previous?.focus?.()
    }
  }, [go])

  if (!item) return null

  return createPortal(
    <div
      ref={dialogRef}
      className="chat-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={item.kind === 'VIDEO' ? 'عرض المقطع' : 'عرض الصورة'}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      onTouchStart={(event) => {
        const touch = event.touches[0]
        touchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null
      }}
      onTouchEnd={(event) => {
        const start = touchStart.current
        const touch = event.changedTouches[0]
        touchStart.current = null
        if (!start || !touch) return
        const dx = touch.clientX - start.x
        const dy = touch.clientY - start.y
        if (Math.abs(dy) > 90 && Math.abs(dy) > Math.abs(dx) * 1.4) {
          onClose()
          return
        }
        // سحبٌ نحو اليمين = التالي في الواجهة العربية.
        if (many && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) go(dx > 0 ? 1 : -1)
      }}
    >
      <header className="chat-viewer__bar">
        <div className="chat-viewer__who">
          <strong>{title}</strong>
          <small>
            {[subtitle, many ? `${formatArNumber(index + 1)} من ${formatArNumber(items.length)}` : null].filter(Boolean).join(' · ')}
          </small>
        </div>
        <div className="chat-viewer__actions">
          <a
            className="chat-viewer__icon"
            href={item.downloadUrl}
            download={item.fileName}
            aria-label={`تنزيل ${item.fileName} (${formatBytes(item.size)})`}
            title={`تنزيل (${formatBytes(item.size)})`}
          >
            <Download size={20} aria-hidden />
          </a>
          <button ref={closeRef} type="button" className="chat-viewer__icon" aria-label="إغلاق" onClick={onClose}>
            <X size={22} aria-hidden />
          </button>
        </div>
      </header>

      <div
        className="chat-viewer__stage"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose()
        }}
      >
        {item.kind === 'IMAGE' ? (
          <img key={item.id} className="chat-viewer__media" src={item.url} alt={item.fileName} draggable={false} />
        ) : unplayable.has(item.id) ? (
          <div className="chat-viewer__fallback" role="status">
            <Film size={40} aria-hidden />
            <strong>لا يدعم هذا المتصفّح تشغيل المقطع</strong>
            <span>غالباً صُوّر بترميز HEVC من آيفون. نزّله وشاهده على جهازك، أو افتح المحادثة من جوالك.</span>
            <a className="chat-viewer__fallback-action" href={item.downloadUrl} download={item.fileName}>
              <Download size={18} aria-hidden />
              تنزيل المقطع ({formatBytes(item.size)})
            </a>
          </div>
        ) : (
          <video
            key={item.id}
            className="chat-viewer__media"
            src={item.url}
            controls
            autoPlay
            playsInline
            preload="auto"
            controlsList="nodownload"
            onError={() => setUnplayable((current) => new Set(current).add(item.id))}
          />
        )}
      </div>

      {many ? (
        <>
          <button
            type="button"
            className="chat-viewer__nav chat-viewer__nav--prev"
            aria-label="السابق"
            onClick={() => go(-1)}
          >
            <ChevronRight size={26} aria-hidden />
          </button>
          <button
            type="button"
            className="chat-viewer__nav chat-viewer__nav--next"
            aria-label="التالي"
            onClick={() => go(1)}
          >
            <ChevronLeft size={26} aria-hidden />
          </button>
          <div className="chat-viewer__strip" role="tablist" aria-label="كل الوسائط">
            {items.map((entry, position) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={position === index}
                aria-label={`${entry.kind === 'VIDEO' ? 'مقطع' : 'صورة'} ${position + 1}`}
                className={`chat-viewer__thumb${position === index ? ' is-active' : ''}`}
                onClick={() => setIndex(position)}
              >
                {entry.kind === 'IMAGE' ? (
                  <img src={entry.url} alt="" loading="lazy" draggable={false} />
                ) : (
                  <>
                    <video src={`${entry.url}#t=0.1`} preload="metadata" muted playsInline tabIndex={-1} />
                    <span className="chat-viewer__thumb-play" aria-hidden>
                      <Play size={12} fill="currentColor" />
                    </span>
                  </>
                )}
              </button>
            ))}
          </div>
        </>
      ) : null}

      {item.kind === 'VIDEO' && item.durationMs ? (
        <span className="chat-viewer__sr" aria-live="polite">
          مقطع مدّته {formatDuration(item.durationMs)}
        </span>
      ) : null}
    </div>,
    document.body,
  )
}

function trapFocus(event: KeyboardEvent, root: HTMLElement | null) {
  if (!root) return
  const focusable = [...root.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), video[controls]')]
  if (!focusable.length) return
  const first = focusable[0]!
  const last = focusable[focusable.length - 1]!
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}
