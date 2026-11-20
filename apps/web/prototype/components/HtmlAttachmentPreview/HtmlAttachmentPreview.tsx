import { HTML_ATTACHMENT_MAX_BYTES } from '@etra/validators'
import { Eye, Maximize2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { HtmlAttachmentFormatError, readHtmlFile } from '../../lib/htmlAttachment'
import { Button } from '../Button/Button'
import { Modal } from '../Modal/Modal'
import './HtmlAttachmentPreview.css'

/**
 * Validates the attachment and returns its HTML unchanged.
 *
 * Mentor files are often slide decks whose slides only appear through their own
 * script. Stripping scripts left an empty card and dead buttons, so the file now
 * runs in the lab runner instead (see `HtmlAttachmentFrame`).
 */
export async function prepareHtmlPreview(blob: Blob): Promise<string> {
  return readHtmlFile(blob)
}

function runnerNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Runs the file inside `/labs/runner.html`: its own response with its own CSP
 * (`runtimeCsp`) plus `sandbox allow-scripts` without same-origin. Scripts run
 * there with an opaque origin: no LMS cookies, storage or parent DOM, no network
 * beyond the runtime assets, and no forms, popups or top navigation.
 * srcdoc/blob would inherit the LMS CSP and block the file's inline scripts.
 */
export function HtmlAttachmentFrame({ title, documentHtml }: { title: string; documentHtml: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const nonce = useMemo(runnerNonce, [documentHtml])
  const canFullscreen = typeof document !== 'undefined' && document.fullscreenEnabled
  return (
    <div className="html-attachment-viewer">
      <iframe
        key={nonce}
        ref={frame}
        className="html-attachment-frame"
        title={title}
        src="/labs/runner.html"
        sandbox="allow-scripts"
        allow="fullscreen"
        referrerPolicy="no-referrer"
        onLoad={() =>
          frame.current?.contentWindow?.postMessage(
            { nonce, job: { language: 'html', code: documentHtml, files: [] } },
            '*',
          )
        }
      />
      {canFullscreen && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => void frame.current?.requestFullscreen().catch(() => undefined)}
        >
          <Maximize2 aria-hidden="true" size={16} />
          ملء الشاشة
        </Button>
      )}
    </div>
  )
}

export function HtmlAttachmentPreviewButton({ title, source }: { title: string; source: string | File }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Eye aria-hidden="true" size={16} />
        معاينة HTML
      </Button>
      {open && (
        <Modal open title={<bdi>{title}</bdi>} size="lg" onClose={() => setOpen(false)}>
          <HtmlAttachmentPreview title={title} source={source} />
        </Modal>
      )}
    </>
  )
}

function HtmlAttachmentPreview({ title, source }: { title: string; source: string | File }) {
  const [result, setResult] = useState<{ html: string } | { error: string } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      let blob: Blob
      if (typeof source === 'string') {
        const response = await fetch(source, {
          signal: controller.signal,
          credentials: 'omit',
          redirect: 'error',
        })
        if (!response.ok) throw new Error('تعذّر تحميل المرفق.')
        if (Number(response.headers.get('Content-Length')) > HTML_ATTACHMENT_MAX_BYTES) {
          throw new HtmlAttachmentFormatError()
        }
        blob = await response.blob()
      } else {
        blob = source
      }
      const html = await prepareHtmlPreview(blob)
      if (!controller.signal.aborted) setResult({ html })
    }
    void load().catch((error: unknown) => {
      if (controller.signal.aborted) return
      setResult({ error: error instanceof HtmlAttachmentFormatError
        ? error.message
        : 'تعذّر عرض المرفق. تحقق من اتصالك وأعد فتح المعاينة.' })
    })
    return () => controller.abort()
  }, [source])

  if (!result) return <p role="status">جارٍ تجهيز معاينة HTML…</p>
  if ('error' in result) return <p role="alert">{result.error}</p>
  return <HtmlAttachmentFrame title={title} documentHtml={result.html} />
}
