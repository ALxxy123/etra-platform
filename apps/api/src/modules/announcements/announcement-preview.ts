import { originOf } from '../../config/security-headers';

/**
 * سياسة وثيقة معاينة البريد.
 *
 * البريد مبنيّ على أنماط سطرية (العملاء يحذفون `<style>`)، فيلزمه
 * `style-src 'unsafe-inline'` — وهو آمن هنا لأن الوثيقة بلا أي سكربت
 * (`script-src 'none'`)، والصور من نطاقات الصور المسموحة وحدها، ولا تُضمَّن
 * إلا في أصل الموقع نفسه.
 */
export function announcementPreviewCsp(
  imgHosts: readonly string[],
  webOrigin?: string,
): string {
  const site = originOf(webOrigin?.trim());
  const ancestors = ["'self'", ...(site ? [site] : [])];
  return [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `img-src 'self' data: ${imgHosts.join(' ')}`.trim(),
    "script-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    `frame-ancestors ${ancestors.join(' ')}`,
  ].join('; ');
}
