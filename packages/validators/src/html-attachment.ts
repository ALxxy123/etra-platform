export const HTML_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const LESSON_HTML_PREFIX = 'lesson-html';

export function isHtmlAttachmentName(name: string): boolean {
  return /\.(?:html|htm)$/i.test(name);
}

/** Identify HTML documents and common fragments. Rendering still requires isolation. */
export function hasHtmlAttachmentMarkup(html: string): boolean {
  let start = html.trimStart();
  while (start.startsWith('<!--')) {
    const end = start.indexOf('-->', 4);
    if (end < 0) return false;
    start = start.slice(end + 3).trimStart();
  }
  const htmlStart = /^(?:<!doctype\s+html(?:\s|>)|<(?:html|head|body|title|meta|style|link|main|article|section|header|footer|nav|aside|div|span|h[1-6]|p|ul|ol|dl|table|figure|pre|blockquote|details|img|form)(?=[\s/>]))/i;
  return !html.includes('\0') && htmlStart.test(start);
}
