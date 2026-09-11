import type { MailMessage } from '../mail/mail.service';
import { escapeHtml, layout } from '../mail/mail.templates';

/**
 * نصّ الإعلان يكتبه الأدمن ويُعرض في بريد الجمهور، فيمرّ عبر escapeHtml
 * ثم تُحوَّل الأسطر إلى فقرات — لا نمرّر HTML خاماً.
 */
export function announcementEmail(params: {
  to: string;
  title: string;
  body: string;
  webOrigin?: string;
  /** رابط موقّع لإيقاف بريد الإعلانات — من تفضيلات البريد */
  unsubscribeUrl?: string;
}): MailMessage {
  const paragraphs = params.body
    .split(/\n{2,}/)
    .map(
      (block) =>
        `<p style="margin:0 0 14px">${escapeHtml(block).replace(/\n/g, '<br />')}</p>`,
    )
    .join('');

  const stop = params.unsubscribeUrl
    ? ` · <a href="${escapeHtml(params.unsubscribeUrl)}" style="color:#5234b7">إيقاف بريد الإعلانات</a>`
    : '';
  const footer = params.webOrigin
    ? `<p style="margin:22px 0 0;color:#6b7280;font-size:13px">تصلك هذه الرسالة لأنك عضو في منصة إترا — ${escapeHtml(params.webOrigin)}${stop}</p>`
    : '';

  // أول سطر من الإعلان يصلح معاينةً في صندوق الوارد — أفضل من تكرار العنوان
  const preheader = params.body.split('\n').find((line) => line.trim())?.trim();

  return {
    to: params.to,
    subject: params.title,
    html: layout(params.title, `${paragraphs}${footer}`, preheader),
    text: [
      params.title,
      params.body,
      ...(params.unsubscribeUrl ? [`إيقاف بريد الإعلانات: ${params.unsubscribeUrl}`] : []),
    ].join('\n\n'),
  };
}
