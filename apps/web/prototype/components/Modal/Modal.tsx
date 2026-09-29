import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './Modal.css'

export type ModalProps = {
  open: boolean
  title: ReactNode
  children: ReactNode
  footer?: ReactNode
  onClose: () => void
  /** `lg` للنوافذ التي تعرض تفاصيل بأعمدة (تفاصيل دفعة مثلاً). */
  size?: 'md' | 'lg'
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * نافذة حوار بسلوك لوحة المفاتيح المتوقَّع: Esc يُغلق، والتركيز يدخل النافذة
 * عند فتحها ويبقى داخلها (Tab يدور) ثم يعود إلى ما كان عليه عند إغلاقها.
 * بلا ذلك يتنقّل مستخدم لوحة المفاتيح خلف الغطاء بين عناصر لا يراها.
 */
export function Modal({ open, title, children, footer, onClose, size = 'md' }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  // الإغلاق يُقرأ من مرجع لا من الاعتماديات: دالة تُنشأ في كل رسم كانت ستعيد
  // تشغيل الأثر فتسرق التركيز من الحقل الذي يكتب فيه المستخدم.
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    const dialog = dialogRef.current
    const first = dialog?.querySelector<HTMLElement>(FOCUSABLE)
    ;(first ?? dialog)?.focus()

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        closeRef.current()
        return
      }
      if (event.key !== 'Tab' || !dialog) return
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (items.length === 0) return
      const head = items[0]!
      const tail = items[items.length - 1]!
      if (event.shiftKey && document.activeElement === head) {
        event.preventDefault()
        tail.focus()
      } else if (!event.shiftKey && document.activeElement === tail) {
        event.preventDefault()
        head.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      previous?.focus?.()
    }
  }, [open])

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div
      className="etra-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className={size === 'lg' ? 'etra-modal etra-modal--lg' : 'etra-modal'}
        role="dialog"
        aria-modal="true"
        aria-labelledby="etra-modal-title"
        tabIndex={-1}
      >
        <div className="etra-modal__header">
          <h2 id="etra-modal-title" className="etra-h4">
            {title}
          </h2>
          <button type="button" className="etra-modal__close" onClick={onClose} aria-label="إغلاق">
            ✕
          </button>
        </div>
        <div className="etra-modal__body">{children}</div>
        {footer ? <div className="etra-modal__footer">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}
