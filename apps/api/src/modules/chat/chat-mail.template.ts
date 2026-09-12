import type { MailMessage } from '../mail/mail.service';
import { button, escapeHtml, layout, siteLink } from '../mail/mail.templates';

export function chatMessageEmail(params: {
  to: string;
  fullName: string;
  senderName: string;
  role: 'student' | 'mentor';
  conversationId: string;
}): MailMessage {
  const title = 'لديك رسالة جديدة في إترا';
  const url = siteLink(undefined, `/${params.role}/chat/${encodeURIComponent(params.conversationId)}`);
  const lead = `أرسل لك ${params.senderName} رسالة جديدة على منصة إترا.`;
  return {
    to: params.to,
    subject: title,
    html: layout(title,
      `<p>مرحباً ${escapeHtml(params.fullName)}،</p>
       <p>${escapeHtml(lead)}</p>
       ${button(url, 'فتح المحادثة')}
       <p>للاطلاع على الرسالة والرد عليها، سجّل الدخول إلى حسابك في إترا. حفاظاً على خصوصيتك، لا نعرض محتوى المحادثة في البريد.</p>`,
      lead),
    text: `مرحباً ${params.fullName}،\n${lead}\nفتح المحادثة: ${url}\nسجّل الدخول للاطلاع على الرسالة والرد عليها.`,
  };
}
