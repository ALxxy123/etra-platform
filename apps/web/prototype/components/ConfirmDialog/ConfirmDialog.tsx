import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import './ConfirmDialog.css'

/**
 * نافذة تأكيد وسؤال بهوية المنصة — بديل `window.confirm` و`window.prompt`.
 *
 * نوافذ المتصفح الأصلية لا تتبع اتجاه الصفحة ولا خطّها، وتختلف من جهاز
 * لآخر، ويعرض بعضها اسم النطاق فوق السؤال؛ وفي جوّال iOS تُحجب بعد تكرارها.
 * هذه الواجهة نفسها لكل الشاشات: `await confirmDialog('…')` تعيد نعم/لا، و
 * `await promptDialog('…')` تعيد النص أو `null` عند الإلغاء.
 *
 * دالتان لا خطّاف: تُستدعيان من أي دالة بلا تعديل مكوّنها. والمضيف (`ConfirmDialogHost`)
 * يُركَّب مرة واحدة في جذر التطبيق؛ وإن غاب (اختبار وحدة، مكوّن خارج الشجرة)
 * عادت الدالتان إلى نافذة المتصفح فلا يُفقد التأكيد أبداً.
 */

type ConfirmOptions = {
  message: string
  title?: string
  confirmLabel?: string
  cancelLabel?: string
  /** إجراء لا رجعة فيه (حذف، سحب): زرّ التأكيد أحمر. */
  danger?: boolean
}

type PromptOptions = ConfirmOptions & {
  placeholder?: string
  /**
   * الإرسال الفارغ مرفوض بالافتراض: كل سؤال في المنصة سببٌ أو اسمٌ لا معنى
   * لفراغه، وكانت الشاشات تُسقط الفارغ بصمت بعد إغلاق النافذة.
   */
  required?: boolean
  defaultValue?: string
}

type Request =
  | { kind: 'confirm'; options: ConfirmOptions; resolve: (value: boolean) => void }
  | { kind: 'prompt'; options: PromptOptions; resolve: (value: string | null) => void }

let enqueue: ((request: Request) => void) | null = null

const DANGER = /حذف|سحب|إلغاء|أرشف|إيقاف|رفض|نهائي/

function normalize<T extends ConfirmOptions>(input: string | T): T {
  return (typeof input === 'string' ? { message: input } : input) as T
}

export function confirmDialog(input: string | ConfirmOptions): Promise<boolean> {
  const options = normalize(input)
  if (!enqueue) return Promise.resolve(typeof window !== 'undefined' && window.confirm(options.message))
  return new Promise((resolve) => enqueue?.({ kind: 'confirm', options, resolve }))
}

export function promptDialog(input: string | PromptOptions): Promise<string | null> {
  const options = normalize<PromptOptions>(input)
  if (!enqueue) return Promise.resolve(typeof window !== 'undefined' ? window.prompt(options.message, options.defaultValue) : null)
  return new Promise((resolve) => enqueue?.({ kind: 'prompt', options, resolve }))
}

export function ConfirmDialogHost() {
  const [queue, setQueue] = useState<Request[]>([])
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const previous = useRef<HTMLElement | null>(null)
  const id = useId()
  const current = queue[0] ?? null
  // نسخة الطابور خارج الحالة: عند الفكّ تُجاب الأسئلة المعلّقة بالرفض، و
  // تحديث الحالة في تنظيف مكوّنٍ يُفكّ لا يُنفَّذ.
  const pending = useRef<Request[]>([])
  pending.current = queue

  useEffect(() => {
    enqueue = (request) => setQueue((items) => [...items, request])
    return () => {
      enqueue = null
      for (const item of pending.current) {
        if (item.kind === 'confirm') item.resolve(false)
        else item.resolve(null)
      }
    }
  }, [])

  useEffect(() => {
    if (!current) return
    previous.current = document.activeElement as HTMLElement | null
    setValue(current.kind === 'prompt' ? current.options.defaultValue ?? '' : '')
    setError('')
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [current])

  function finish(accepted: boolean) {
    if (!current) return
    if (current.kind === 'prompt' && accepted) {
      const text = value.trim()
      if ((current.options.required ?? true) && !text) {
        setError('هذا الحقل مطلوب')
        return
      }
      current.resolve(text)
    } else if (current.kind === 'prompt') {
      current.resolve(null)
    } else {
      current.resolve(accepted)
    }
    dialog.current?.close()
    setQueue((items) => items.slice(1))
    previous.current?.focus?.()
  }

  const options = current?.options
  const danger = options ? options.danger ?? DANGER.test(options.message) : false

  return (
    <dialog
      ref={dialog}
      className="etra-confirm"
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-message`}
      onCancel={(event) => {
        event.preventDefault()
        finish(false)
      }}
    >
      {options ? (
        <form
          method="dialog"
          className="etra-confirm__body"
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            finish(true)
          }}
        >
          <h2 id={`${id}-title`} className="etra-confirm__title">{options.title ?? (current?.kind === 'prompt' ? 'مطلوب توضيح' : 'تأكيد الإجراء')}</h2>
          <p id={`${id}-message`} className="etra-confirm__message">{options.message}</p>
          {current?.kind === 'prompt' ? (
            <div className="etra-confirm__field">
              <textarea
                autoFocus
                rows={3}
                maxLength={500}
                value={value}
                placeholder={(options as PromptOptions).placeholder ?? 'اكتب هنا…'}
                aria-label={options.message}
                aria-invalid={error ? true : undefined}
                onChange={(event) => {
                  setValue(event.target.value)
                  setError('')
                }}
              />
              {error ? <p className="etra-confirm__error" role="alert">{error}</p> : null}
            </div>
          ) : null}
          <div className="etra-confirm__actions">
            <button type="button" className="etra-btn etra-btn--secondary" autoFocus={current?.kind === 'confirm'} onClick={() => finish(false)}>
              {options.cancelLabel ?? 'إلغاء'}
            </button>
            <button type="submit" className={`etra-btn ${danger ? 'etra-btn--danger' : 'etra-btn--primary'}`}>
              {options.confirmLabel ?? (current?.kind === 'prompt' ? 'متابعة' : 'نعم، متابعة')}
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  )
}
