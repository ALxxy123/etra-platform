import type { MailMessage } from '../mail/mail.service';
import { escapeHtml } from '../mail/mail.templates';

/**
 * نصّ الإعلان يكتبه الأدمن ويُعرض في بريد الجمهور، فيمرّ عبر escapeHtml
 * ثم تُحوَّل الأسطر إلى فقرات — لا نمرّر HTML خاماً.
 */
export function announcementEmail(params: {
  to: string;
  title: string;
  body: string;
  webOrigin?: string;
}): MailMessage {
  const paragraphs = params.body
    .split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br />')}</p>`)
    .join('');

  const footer = params.webOrigin
    ? `<p style="color:#6b7280;font-size:13px">تصلك هذه الرسالة لأنك عضو في منصة إترا — ${escapeHtml(params.webOrigin)}</p>`
    : '';

  return {
    to: params.to,
    subject: params.title,
    html: `<!doctype html>
<html lang="ar" dir="rtl">
<body style="margin:0;padding:24px;background:#f6f7fb;font-family:Tahoma,Arial,sans-serif;color:#17211b">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e6e8ef">
    <div style="background:#5234b7;color:#fff;padding:18px 24px;font-size:20px;font-weight:bold">إترا</div>
    <div style="padding:24px;line-height:1.9;font-size:15px">
      <h1 style="margin:0 0 12px;font-size:19px">${escapeHtml(params.title)}</h1>
      ${paragraphs}
      ${footer}
    </div>
  </div>
</body>
</html>`,
    text: `${params.title}\n\n${params.body}`,
  };
}
