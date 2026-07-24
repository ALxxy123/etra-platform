import type { MailMessage } from './mail.service';

/** يمنع حقن HTML من بيانات المستخدم داخل قوالب البريد */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const BRAND = '#5234b7';

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<body style="margin:0;padding:24px;background:#f6f7fb;font-family:Tahoma,Arial,sans-serif;color:#17211b">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e6e8ef">
    <div style="background:${BRAND};color:#fff;padding:18px 24px;font-size:20px;font-weight:bold">إترا</div>
    <div style="padding:24px;line-height:1.9;font-size:15px">
      <h1 style="margin:0 0 12px;font-size:19px">${escapeHtml(title)}</h1>
      ${bodyHtml}
    </div>
    <div style="padding:14px 24px;background:#fafbfd;color:#6b7280;font-size:12px">
      هذه رسالة آلية من منصة إترا التعليمية.
    </div>
  </div>
</body>
</html>`;
}

function button(url: string, label: string): string {
  return `<p style="margin:20px 0"><a href="${escapeHtml(url)}" style="background:${BRAND};color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;display:inline-block">${escapeHtml(label)}</a></p>`;
}

export function passwordResetEmail(to: string, resetUrl: string): MailMessage {
  const title = 'إعادة تعيين كلمة المرور';
  return {
    to,
    subject: `${title} — إترا`,
    html: layout(
      title,
      `<p>وصلنا طلب إعادة تعيين كلمة المرور لحسابك في إترا.</p>
       ${button(resetUrl, 'إعادة تعيين كلمة المرور')}
       <p>ينتهي الرابط خلال ساعة واحدة. إن لم تطلب ذلك فتجاهل الرسالة، ولن يتغيّر شيء.</p>`,
    ),
    text: [
      'وصلنا طلب إعادة تعيين كلمة المرور لحسابك في إترا.',
      `استخدم الرابط خلال ساعة واحدة: ${resetUrl}`,
      'إن لم تطلب ذلك فتجاهل هذه الرسالة.',
    ].join('\n\n'),
  };
}

export function paymentReceiptEmail(params: {
  to: string;
  fullName: string;
  description: string;
  amount: number;
  currency: string;
  paymentId: string;
  invoiceUrl?: string;
}): MailMessage {
  const title = 'تم استلام دفعتك';
  const amount = `${params.amount.toFixed(2)} ${params.currency}`;
  return {
    to: params.to,
    subject: `${title} — إترا`,
    html: layout(
      title,
      `<p>أهلاً ${escapeHtml(params.fullName)}، شكراً لشرائك من إترا.</p>
       <table style="width:100%;border-collapse:collapse;margin:16px 0">
         <tr><td style="padding:8px 0;color:#6b7280">المشترى</td><td style="padding:8px 0;text-align:left">${escapeHtml(params.description)}</td></tr>
         <tr><td style="padding:8px 0;color:#6b7280">المبلغ</td><td style="padding:8px 0;text-align:left;font-weight:bold">${escapeHtml(amount)}</td></tr>
         <tr><td style="padding:8px 0;color:#6b7280">رقم العملية</td><td style="padding:8px 0;text-align:left;direction:ltr">${escapeHtml(params.paymentId)}</td></tr>
       </table>
       ${params.invoiceUrl ? button(params.invoiceUrl, 'عرض الفاتورة الضريبية') : ''}
       <p>صار بإمكانك الدخول إلى ما اشتريته من لوحتك في إترا مباشرة.</p>`,
    ),
    text: [
      `أهلاً ${params.fullName}، شكراً لشرائك من إترا.`,
      `المشترى: ${params.description}`,
      `المبلغ: ${amount}`,
      `رقم العملية: ${params.paymentId}`,
      ...(params.invoiceUrl ? [`الفاتورة: ${params.invoiceUrl}`] : []),
    ].join('\n'),
  };
}

export function subscriptionRenewedEmail(params: {
  to: string;
  fullName: string;
  amount: number;
  currency: string;
  periodEnd?: Date;
}): MailMessage {
  const title = 'تم تجديد اشتراكك';
  const amount = `${params.amount.toFixed(2)} ${params.currency}`;
  const until = params.periodEnd
    ? params.periodEnd.toISOString().slice(0, 10)
    : null;
  return {
    to: params.to,
    subject: `${title} — إترا`,
    html: layout(
      title,
      `<p>أهلاً ${escapeHtml(params.fullName)}، تم تجديد اشتراكك بنجاح بمبلغ ${escapeHtml(amount)}.</p>
       ${until ? `<p>اشتراكك سارٍ حتى <strong>${escapeHtml(until)}</strong>.</p>` : ''}
       <p>يمكنك إدارة الاشتراك أو إيقاف التجديد من صفحة الاشتراكات في حسابك.</p>`,
    ),
    text: [
      `أهلاً ${params.fullName}، تم تجديد اشتراكك بمبلغ ${amount}.`,
      ...(until ? [`سارٍ حتى ${until}.`] : []),
    ].join('\n'),
  };
}
