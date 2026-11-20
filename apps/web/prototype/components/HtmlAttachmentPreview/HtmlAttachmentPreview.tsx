import { HTML_ATTACHMENT_MAX_BYTES } from '@etra/validators'
import { Eye } from 'lucide-react'
import { useEffect, useState } from 'react'
import { HtmlAttachmentFormatError, readHtmlFile } from '../../lib/htmlAttachment'
import { Button } from '../Button/Button'
import { Modal } from '../Modal/Modal'
import './HtmlAttachmentPreview.css'

export async function prepareHtmlPreview(blob: Blob): Promise<string> {
  const html = await readHtmlFile(blob)

  const { default: DOMPurify } = await import('dompurify')
  const root = DOMPurify.sanitize(html, {
    WHOLE_DOCUMENT: true,
    RETURN_DOM: true,
    FORBID_TAGS: ['base', 'form', 'iframe', 'link', 'meta', 'object', 'embed', 'script'],
    FORBID_ATTR: ['href', 'xlink:href', 'action', 'formaction', 'ping', 'autofocus'],
  })
  if (!(root instanceof HTMLElement) || root.localName !== 'html') throw new HtmlAttachmentFormatError()
  const head = root.querySelector('head') ?? root.insertBefore(document.createElement('head'), root.firstChild)
  const policy = document.createElement('meta')
  policy.httpEquiv = 'Content-Security-Policy'
  policy.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'"
  head.prepend(policy)

  if (!root.hasAttribute('dir')) root.dir = 'auto'
  return '<!doctype html>' + root.outerHTML
}

export function HtmlAttachmentFrame({ title, documentHtml }: { title: string; documentHtml: string }) {
  return (
    <iframe
      className="html-attachment-frame"
      title={title}
      srcDoc={documentHtml}
      sandbox=""
      referrerPolicy="no-referrer"
    />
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
