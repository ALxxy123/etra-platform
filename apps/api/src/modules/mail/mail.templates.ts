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

/**
 * رمز التحقق. الرمز يُعرض كبيراً ومتباعد الأرقام لأنه يُقرأ ويُنسخ يدوياً،
 * ويُكرَّر في النص العادي لعملاء البريد التي لا تعرض HTML.
 */
export function otpEmail(params: {
  to: string;
  fullName: string;
  code: string;
  purpose: 'REGISTER' | 'LOGIN';
  minutes: number;
}): MailMessage {
  const isRegister = params.purpose === 'REGISTER';
  const title = isRegister ? 'تأكيد بريدك الإلكتروني' : 'رمز تسجيل الدخول';
  const lead = isRegister
    ? 'أهلاً بك في إترا. استخدم هذا الرمز لتأكيد بريدك وتفعيل حسابك:'
    : 'استخدم هذا الرمز لإكمال تسجيل دخولك:';

  return {
    to: params.to,
    subject: `${params.code} — ${title} | إترا`,
    html: layout(
      title,
      `<p>مرحباً ${escapeHtml(params.fullName)}،</p>
       <p>${lead}</p>
       <p style="margin:24px 0;text-align:center">
         <span style="display:inline-block;background:#f4f2fb;color:${BRAND};
           font-size:34px;font-weight:bold;letter-spacing:10px;
           padding:14px 26px;border-radius:12px;direction:ltr">${escapeHtml(params.code)}</span>
       </p>
       <p>الرمز صالح لمدة ${params.minutes} دقائق ولمرة واحدة فقط.</p>
       <p style="color:#6b7280;font-size:13px">
         إن لم تطلب هذا الرمز فتجاهل الرسالة، ولا تشاركه مع أحد إطلاقاً —
         فريق إترا لن يطلبه منك أبداً.
       </p>`,
    ),
    text: [
      `مرحباً ${params.fullName}،`,
      lead,
      `الرمز: ${params.code}`,
      `صالح ${params.minutes} دقائق ولمرة واحدة.`,
      'إن لم تطلبه فتجاهل الرسالة، ولا تشاركه مع أحد.',
    ].join('\n\n'),
  };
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
