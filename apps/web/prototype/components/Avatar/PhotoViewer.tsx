import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

type PhotoViewerProps = {
  src: string
  name: string
  caption?: string
  onClose: () => void
}

/**
 * صورة الملف الشخصي مكبّرة فوق الصفحة.
 *
 * Esc والنقر خارج الصورة يُغلقان، والتركيز يدخل زرّ الإغلاق ثم يعود إلى
 * الصورة الصغيرة التي فتحتها. والتمرير خلفها موقوف ما دامت مفتوحة.
 */
export function PhotoViewer({ src, name, caption, onClose }: PhotoViewerProps) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Tab') {
        // زرّ واحد قابل للتركيز: Tab يبقى عليه بدل الخروج خلف الغطاء.
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Escape') onCloseRef.current()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      previous?.focus?.()
    }
  }, [])

  return createPortal(
    <div
      className="etra-photo-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={`صورة ${name}`}
      onClick={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <button ref={closeRef} type="button" className="etra-photo-viewer__close" aria-label="إغلاق" onClick={onClose}>
        <X size={22} aria-hidden />
      </button>
      <figure className="etra-photo-viewer__figure">
        <img src={src} alt={`صورة ${name}`} />
        <figcaption>
          <strong>{name}</strong>
          {caption ? <span>{caption}</span> : null}
        </figcaption>
      </figure>
    </div>,
    document.body,
  )
}
