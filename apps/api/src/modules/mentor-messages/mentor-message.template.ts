import type { MailMessage } from '../mail/mail.service';
import {
  MAIL_THEME,
  button,
  escapeHtml,
  layout,
  note,
  siteLink,
} from '../mail/mail.templates';
import {
  formatAnnouncementBody,
  greetingName,
} from '../announcements/announcement.template';

const { BRAND, INK, MUTED, BORDER } = MAIL_THEME;

export type MentorMessageEmailInput = {
  to: string;
  recipientName: string | null;
  mentorName: string;
  courseId: string;
  courseTitle: string;
  subject: string;
  body: string;
  /** نسخة التجربة التي يرسلها المرشد إلى بريده قبل الإرسال الفعلي. */
  test?: boolean;
};

/** أول سطر غير فارغ مختصراً — يظهر في قائمة الوارد بجانب العنوان. */
export function mentorMessagePreheader(body: string): string {
  const line = body
    .split('\n')
    .map((part) => part.replace(/\*\*/g, '').replace(/^[-•]\s+/, '').trim())
    .find(Boolean) ?? '';
  return line.length > 110 ? `${line.slice(0, 109).trimEnd()}…` : line;
}

/**
 * رسالة المرشد إلى مشتركي معسكره.
 *
 * النص يكتبه المرشد ولا يدخل HTML خام أبداً: يمرّ بـ`formatAnnouncementBody`
 * (escape ثم فقرات وقوائم وعريض). والروابط في الأزرار داخل المنصة وحدها، فلا
 * يصير بريد إترا بوابة تصيّد لو سُرق حساب مرشد. وبريد المرشد لا يُكشف: الرد
 * يكون من محادثات المنصة.
 */
export function mentorMessageEmail(input: MentorMessageEmailInput): MailMessage {
  const first = greetingName(input.recipientName);
  const bootcampUrl = siteLink(
    `/student/bootcamps/${encodeURIComponent(input.courseId)}`,
    '/student/bootcamps',
  );
  const chatUrl = siteLink('/student/chat', '/student');
  const subjectLine = `${input.test ? '[تجربة] ' : ''}${input.subject}`;

  const senderCard = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;border:1px solid ${BORDER};border-radius:12px">
      <tr>
        <td width="44" valign="middle" style="padding:12px 14px 12px 0">
          <div style="width:40px;height:40px;line-height:40px;border-radius:20px;background:${BRAND};color:#ffffff;font-size:17px;font-weight:700;text-align:center">${escapeHtml(input.mentorName.trim().charAt(0) || 'م')}</div>
        </td>
        <td valign="middle" style="padding:12px 10px 12px 14px;font-size:13px;line-height:1.7;color:${MUTED}">
          <strong style="display:block;font-size:15px;color:${INK}">${escapeHtml(input.mentorName)}</strong>
          مرشد معسكر «${escapeHtml(input.courseTitle)}»
        </td>
      </tr>
    </table>`;

  const testBanner = input.test
    ? `<p style="margin:0 0 18px;padding:10px 14px;border-radius:10px;background:#fff7e6;color:#8a5a00;font-size:13px">نسخة تجربة وصلت إلى بريدك وحدك — لم تُرسل إلى الطلاب بعد.</p>`
    : '';

  const html = layout(
    input.subject,
    `${testBanner}${senderCard}
     <p style="margin:0 0 14px">${first ? `مرحباً ${escapeHtml(first)}،` : 'مرحباً،'}</p>
     ${formatAnnouncementBody(input.body)}
     <p style="margin:6px 0 0;color:${MUTED}">مع التحية،<br /><strong style="color:${INK}">${escapeHtml(input.mentorName)}</strong></p>
     ${button(bootcampUrl, 'فتح المعسكر')}
     ${note(
       `وصلتك هذه الرسالة لأنك مشترك في معسكر «${escapeHtml(input.courseTitle)}» على منصة إترا.
        للرد على مرشدك أو سؤاله استخدم
        <a href="${escapeHtml(chatUrl)}" style="color:${BRAND};text-decoration:none;font-weight:700">المحادثات داخل المنصة</a>.`,
     )}`,
    mentorMessagePreheader(input.body),
  );

  const text = [
    ...(input.test ? ['[نسخة تجربة — لم تُرسل إلى الطلاب بعد]'] : []),
    `رسالة من ${input.mentorName} — مرشد معسكر «${input.courseTitle}»`,
    first ? `مرحباً ${first}،` : 'مرحباً،',
    input.body.trim().replace(/\*\*(.+?)\*\*/g, '$1'),
    `مع التحية،\n${input.mentorName}`,
    `فتح المعسكر: ${bootcampUrl}`,
    `للرد على مرشدك استخدم المحادثات داخل المنصة: ${chatUrl}`,
  ].join('\n\n');

  return { to: input.to, subject: subjectLine, html, text };
}
