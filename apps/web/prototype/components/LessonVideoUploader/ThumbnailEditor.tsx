import { useEffect, useId, useRef, useState } from 'react'
import { backendErrorMessage, backendPost } from '../../lib/backendClient'

const MAX_BYTES = 5 * 1024 * 1024
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

/** Custom posters stay in private video storage; only the normalized image is used. */
export function ThumbnailEditor(props: { uploadId: string; refresh: () => Promise<void> }) {
  // New video, new selection and request lifetime. An old save cannot clear the
  // next video's file or display its success message after navigation.
  return <ThumbnailEditorForUpload key={props.uploadId} {...props} />
}

function ThumbnailEditorForUpload({ uploadId, refresh }: { uploadId: string; refresh: () => Promise<void> }) {
  const id = useId()
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const previewRef = useRef<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      abortRef.current?.abort()
      if (previewRef.current) URL.revokeObjectURL(previewRef.current)
    }
  }, [])

  function selectFile(next: File | null) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current)
    const url = next ? URL.createObjectURL(next) : null
    previewRef.current = url
    setPreview(url)
    setFile(next)
    if (!next && inputRef.current) inputRef.current.value = ''
  }

  async function save() {
    if (!file || busy) return
    setBusy(true)
    setMessage(null)
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const ticket = await backendPost<{ uploadUrl: string; contentType: string; token: string }>(
        `/lesson-videos/${uploadId}/thumbnail/upload`, { contentType: file.type, sizeBytes: file.size },
      )
      if (!mounted.current || controller.signal.aborted) return
      const response = await fetch(ticket.uploadUrl, {
        method: 'PUT', body: file, headers: { 'Content-Type': ticket.contentType }, signal: controller.signal,
      })
      if (!response.ok) throw new Error('تعذّر رفع الصورة. أعد المحاولة.')
      if (!mounted.current || controller.signal.aborted) return
      await backendPost(`/lesson-videos/${uploadId}/thumbnail/finalize`, { token: ticket.token })
      if (!mounted.current) return
      selectFile(null)
      setMessage('حُفظت الصورة المصغّرة.')
      await refresh()
    } catch (error) {
      if (mounted.current && !controller.signal.aborted) setMessage(backendErrorMessage(error, 'تعذّر حفظ الصورة المصغّرة.'))
    } finally {
      if (mounted.current) setBusy(false)
      if (abortRef.current === controller) abortRef.current = null
    }
  }

  return <div className="lvu-subtitles">
    <label className="lvu-meta" htmlFor={id}>الصورة المصغّرة المخصّصة</label>
    <input ref={inputRef} id={id} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
      aria-describedby={`${id}-hint`}
      onChange={(event) => {
        const next = event.target.files?.[0]
        setMessage(null)
        if (!next) { selectFile(null); return }
        if (!TYPES.has(next.type) || next.size <= 0 || next.size > MAX_BYTES) {
          setMessage('اختر صورة JPEG أو PNG أو WebP لا تتجاوز 5 ميغابايت.')
          selectFile(null)
          return
        }
        selectFile(next)
      }} />
    <span id={`${id}-hint`} className="lvu-meta">صورة ثابتة حتى 5 ميغابايت. تُفحص قبل اعتمادها.</span>
    {/* The local blob is a temporary file preview, so no server image loader can fetch it. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {preview ? <img src={preview} alt="معاينة الصورة المصغّرة المختارة" width={240} height={135}
      style={{ maxWidth: '100%', objectFit: 'contain' }} /> : null}
    {file ? <button type="button" className="etra-btn etra-btn--ghost etra-btn--sm" disabled={busy} onClick={() => void save()}>
      {busy ? 'جارٍ حفظ الصورة…' : 'حفظ الصورة المصغّرة'}
    </button> : null}
    {message ? <span role="status">{message}</span> : null}
  </div>
}
