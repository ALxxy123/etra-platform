import { hasHtmlAttachmentMarkup, HTML_ATTACHMENT_MAX_BYTES, LESSON_HTML_PREFIX } from '@etra/validators'

export class HtmlAttachmentFormatError extends Error {
  constructor() {
    super('اختر ملف HTML صالحًا بترميز UTF-8 وحجم لا يتجاوز ٥ ميغابايت.')
  }
}

export function isStoredLessonHtml(url: string): boolean {
  try {
    const { protocol, pathname } = new URL(url)
    return (protocol === 'https:' || protocol === 'http:') &&
      new RegExp(`/${LESSON_HTML_PREFIX}/\\d{4}-\\d{2}-\\d{2}/[^/]+\\.txt$`).test(pathname)
  } catch {
    return false
  }
}

export async function readHtmlFile(blob: Blob): Promise<string> {
  if (!blob.size || blob.size > HTML_ATTACHMENT_MAX_BYTES) throw new HtmlAttachmentFormatError()
  const bytes = await blob.arrayBuffer()
  try {
    const html = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    if (hasHtmlAttachmentMarkup(html)) return html
  } catch {
    throw new HtmlAttachmentFormatError()
  }
  throw new HtmlAttachmentFormatError()
}
