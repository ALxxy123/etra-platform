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
const BRAND_SOFT = '#8b5cf6';
const INK = '#17211b';
const MUTED = '#6b7280';
const SURFACE = '#f4f5fa';
const BORDER = '#e7e9f2';
const FONT = "'Segoe UI',Tahoma,Arial,'Helvetica Neue',sans-serif";

/** ألوان الهوية للقوالب الأغنى (الإعلانات) — مصدر واحد مع الهيكل. */
export const MAIL_THEME = { BRAND, BRAND_SOFT, INK, MUTED, SURFACE, BORDER, FONT } as const;

/**
 * أصل الموقع وقت الإرسال لا وقت تحميل الوحدة — الاختبارات تضبط البيئة بعد
 * الاستيراد، والقيمة تُقرأ هنا فتبقى صحيحة في الحالتين.
 */
export function webOrigin(): string {
  return (
    process.env.WEB_ORIGIN?.trim().replace(/\/+$/, '') || 'https://etra.sa'
  );
}

/**
 * لوقو البريد نسخة مقصوصة على حدود الكلمة بخلفية بيضاء صريحة: النسخة
 * المربّعة تظهر ضئيلة وسط فراغها، والشفافة تنقلب سوداء في بعض العملاء.
 */
function logoUrl(): string {
  return `${webOrigin()}/logo-email.png`;
}

/** تاريخ ووقت بتوقيت الرياض بالتقويم الميلادي — «١٠ نوفمبر ٢٠٢٦ في ٩:٠٠ م». */
export function riyadhDateTime(value: unknown): string | null {
  if (typeof value !== 'string' && !(value instanceof Date)) return null;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return null;
  return new Intl.DateTimeFormat('ar-SA', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Asia/Riyadh',
    calendar: 'gregory',
  }).format(parsed);
}

/**
 * رابط داخل المنصة فقط. أي أصلٍ آخر أو بروتوكول غير http(s) أو اسم مستخدم في
 * الرابط يسقط إلى المسار الافتراضي — بياناتٌ مخزّنة لا تصير بوابة تصيّد.
 */
export function siteLink(input: string | undefined, fallback: string): string {
  const origin = new URL(webOrigin()).origin;
  if (input) {
    try {
      const url = new URL(input, origin);
      if (
        url.origin === origin &&
        (url.protocol === 'https:' || url.protocol === 'http:') &&
        !url.username &&
        !url.password
      ) {
        return url.toString();
      }
    } catch {
      // الرابط غير الصالح لا يدخل رسالة
    }
  }
  return new URL(fallback, origin).toString();
}

/**
 * الهيكل المشترك لكل رسائل المنصة.
 *
 * مبني على جداول لا على `div`: Outlook يتجاهل معظم تخطيط CSS الحديث، والجدول
 * هو ما يُعرض متوقّعاً في كل عميل بريد. وكل التنسيق سطري (inline) لأن كثيراً
 * من العملاء يحذف `<style>` من الرأس.
 *
 * @param preheader النص الذي يظهر في قائمة الوارد بجانب العنوان — إن تُرك
 *   فارغاً عرض العميل أول سطر من المتن وهو غالباً «مرحباً فلان».
 * @param options.hero صورة بعرض الرسالة كاملاً تحت الشعار (رسائل الإعلانات).
 *   المصدر يُفترض بعرض 1200 — ضعف 600 — فتبقى حادّة على شاشات الريتنا.
 */
export function layout(
  title: string,
  bodyHtml: string,
  preheader?: string,
  options: { hero?: { url: string; alt: string; href?: string } } = {},
): string {
  const year = new Date().getFullYear();
  const site = webOrigin();
  return `<!doctype html>
<html lang="ar" dir="rtl" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta http-equiv="x-ua-compatible" content="ie=edge" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:${SURFACE};font-family:${FONT};color:${INK};-webkit-font-smoothing:antialiased">
  ${
    preheader
      ? `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${escapeHtml(preheader)}</div>`
      : ''
  }
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${SURFACE}">
    <tr>
      <td align="center" style="padding:32px 16px">

        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid ${BORDER};border-radius:16px;overflow:hidden">

          <tr>
            <td style="height:4px;line-height:4px;font-size:0;background:${BRAND};background-image:linear-gradient(90deg,${BRAND} 0%,${BRAND_SOFT} 100%)">&nbsp;</td>
          </tr>

          <tr>
            <td align="center" style="padding:30px 32px 22px">
              <a href="${escapeHtml(site)}" style="text-decoration:none;border:0">
                <img src="${escapeHtml(logoUrl())}" width="168" height="49" alt="إترا"
                     style="display:block;border:0;outline:none;text-decoration:none;width:168px;height:auto;max-width:70%" />
              </a>
            </td>
          </tr>

          ${options.hero ? heroRow(options.hero) : `<tr>
            <td style="padding:0 32px"><div style="height:1px;background:${BORDER};font-size:0;line-height:0">&nbsp;</div></td>
          </tr>`}

          <tr>
            <td style="padding:28px 32px 32px;font-size:15px;line-height:1.9;color:${INK}">
              <h1 style="margin:0 0 18px;font-size:21px;line-height:1.5;font-weight:700;color:${INK}">${escapeHtml(title)}</h1>
              ${bodyHtml}
            </td>
          </tr>

          <tr>
            <td style="padding:20px 32px 26px;background:#fbfbfe;border-top:1px solid ${BORDER}">
              <p style="margin:0 0 6px;font-size:13px;color:${MUTED};line-height:1.8">
                هذه رسالة آلية من <strong style="color:${INK}">منصة إترا التعليمية</strong> — لا حاجة للرد عليها.
              </p>
              <p style="margin:0;font-size:12px;color:${MUTED};line-height:1.8">
                <a href="${escapeHtml(site)}" style="color:${BRAND};text-decoration:none">${escapeHtml(site.replace(/^https?:\/\//, ''))}</a>
                &nbsp;·&nbsp; جميع الحقوق محفوظة © ${year}
              </p>
            </td>
          </tr>

        </table>

      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * صف الصورة الرئيسية. `width="600"` صفةً لا CSS فقط: Outlook لويندوز يتجاهل
 * `max-width` ويرسم الصورة بعرضها الطبيعي (1200) فيكسر التخطيط.
 */
function heroRow(hero: { url: string; alt: string; href?: string }): string {
  const image = `<img src="${escapeHtml(hero.url)}" width="600" alt="${escapeHtml(hero.alt)}"
                 style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;text-decoration:none" />`;
  return `<tr>
            <td style="padding:0;font-size:0;line-height:0">${
              hero.href
                ? `<a href="${escapeHtml(hero.href)}" style="text-decoration:none;border:0">${image}</a>`
                : image
            }</td>
          </tr>`;
}

/**
 * زر رئيسي موسَّط. الحشو على الوسم `a` نفسه ليبقى قابلاً للنقر كاملاً في
 * Outlook، والتوسيط بـ`align` لا بـCSS لأن جدول shrink-to-fit داخل سياق RTL
 * ينزلق إلى اليسار في كثير من عملاء البريد.
 */
export function button(url: string, label: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0">
      <tr><td align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0">
          <tr><td align="center" style="border-radius:10px;background:${BRAND}">
            <a href="${escapeHtml(url)}"
               style="display:inline-block;padding:14px 32px;font-family:${FONT};font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px">${escapeHtml(label)}</a>
          </td></tr>
        </table>
      </td></tr>
    </table>`;
}

/** فقرة تحذير/طمأنة بخلفية خفيفة — تُستخدم لملاحظات الأمان. */
export function note(html: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0;background:#f7f6fd;border-radius:10px">
      <tr><td style="padding:14px 16px;font-size:13px;line-height:1.9;color:${MUTED}">${html}</td></tr>
    </table>`;
}

/**
 * رمز التحقق من **البريد الجامعي**.
 *
 * قالب مستقلّ عن `otpEmail` لأن الوجهة مختلفة: هذه الرسالة تصل إلى بريد
 * الجامعة لا إلى بريد الحساب، ويجب أن يفهم قارئها لماذا وصلته أصلاً — وإلا
 * بدت رسالة تصيّد. ولذلك تذكر اسم الجامعة والغرض صراحةً.
 */
export function studentVerificationOtpEmail(params: {
  to: string;
  fullName: string;
  code: string;
  universityName: string;
  minutes: number;
  resendMinutes?: number;
}): MailMessage {
  const title = 'تأكيد بريدك الجامعي';
  const lead = `لتفعيل خصم الطالب على حسابك في إترا، أكّد أن هذا البريد الجامعي (${params.universityName}) يخصّك:`;
  const resendLine = params.resendMinutes
    ? `لم يصلك الرمز؟ يمكنك طلب رمز جديد من الصفحة نفسها بعد ${minutesLabel(params.resendMinutes)}.`
    : null;

  return {
    to: params.to,
    subject: `${params.code} — ${title} | إترا`,
    html: layout(
      title,
      `<p style="margin:0 0 6px">مرحباً ${escapeHtml(params.fullName)}،</p>
       <p style="margin:0 0 4px;color:${MUTED}">${escapeHtml(lead)}</p>

       <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0">
         <tr><td align="center" style="background:#f4f2fb;border:1px solid #e4dffa;border-radius:14px;padding:22px 16px">
           <div style="font-family:${FONT};font-size:38px;font-weight:700;letter-spacing:12px;color:${BRAND};direction:ltr;line-height:1.2">${escapeHtml(params.code)}</div>
           <div style="margin-top:10px;font-size:12px;color:${MUTED}">صالح ${minutesLabel(params.minutes)} · لمرة واحدة فقط</div>
         </td></tr>
       </table>

       ${resendLine ? `<p style="margin:0;font-size:14px;color:${MUTED}">${escapeHtml(resendLine)}</p>` : ''}

       ${note(
         `<strong style="color:${INK}">لا تشارك هذا الرمز مع أحد إطلاقاً.</strong><br />
          وإن لم تكن أنت من طلب ربط هذا البريد بحساب في إترا، فتجاهل الرسالة —
          لن يُربط شيء ولن يحدث لحسابك الجامعي أي تغيير.`,
       )}`,
      'رمز تأكيد بريدك الجامعي في إترا',
    ),
    text: [
      `مرحباً ${params.fullName}،`,
      lead,
      `الرمز: ${params.code}`,
      `صالح ${minutesLabel(params.minutes)} ولمرة واحدة.`,
      ...(resendLine ? [resendLine] : []),
      'لا تشاركه مع أحد. إن لم تطلبه فتجاهل الرسالة.',
    ].join('\n\n'),
  };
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
  /** بعد كم دقيقة يُسمح بطلب رمز جديد — يُذكر صراحةً فلا ينتظر المستخدم حائراً. */
  resendMinutes?: number;
}): MailMessage {
  const isRegister = params.purpose === 'REGISTER';
  const title = isRegister ? 'تأكيد بريدك الإلكتروني' : 'رمز تسجيل الدخول';
  const lead = isRegister
    ? 'أهلاً بك في إترا. استخدم الرمز التالي لتأكيد بريدك وتفعيل حسابك:'
    : 'استخدم الرمز التالي لإكمال تسجيل دخولك:';
  const resendLine = params.resendMinutes
    ? `لم يصلك الرمز؟ يمكنك طلب رمز جديد من الصفحة نفسها بعد ${minutesLabel(params.resendMinutes)}.`
    : null;

  return {
    to: params.to,
    subject: `${params.code} — ${title} | إترا`,
    html: layout(
      title,
      `<p style="margin:0 0 6px">مرحباً ${escapeHtml(params.fullName)}،</p>
       <p style="margin:0 0 4px;color:${MUTED}">${lead}</p>

       <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0">
         <tr><td align="center" style="background:#f4f2fb;border:1px solid #e4dffa;border-radius:14px;padding:22px 16px">
           <div style="font-family:${FONT};font-size:38px;font-weight:700;letter-spacing:12px;color:${BRAND};direction:ltr;line-height:1.2">${escapeHtml(params.code)}</div>
           <div style="margin-top:10px;font-size:12px;color:${MUTED}">صالح ${minutesLabel(params.minutes)} · لمرة واحدة فقط</div>
         </td></tr>
       </table>

       ${resendLine ? `<p style="margin:0;font-size:14px;color:${MUTED}">${escapeHtml(resendLine)}</p>` : ''}

       ${note(
         `<strong style="color:${INK}">لا تشارك هذا الرمز مع أحد إطلاقاً.</strong><br />
          فريق إترا لن يطلبه منك في أي مكالمة أو رسالة. وإن لم تكن أنت من طلبه،
          فتجاهل هذه الرسالة — لن يحدث شيء لحسابك.`,
       )}`,
      isRegister ? 'رمز تأكيد بريدك في إترا' : 'رمز تسجيل الدخول إلى إترا',
    ),
    text: [
      `مرحباً ${params.fullName}،`,
      lead,
      `الرمز: ${params.code}`,
      `صالح ${minutesLabel(params.minutes)} ولمرة واحدة.`,
      ...(resendLine ? [resendLine] : []),
      'لا تشاركه مع أحد. إن لم تطلبه فتجاهل الرسالة.',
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
      `<p style="margin:0 0 6px">وصلنا طلب إعادة تعيين كلمة المرور لحسابك في إترا.</p>
       <p style="margin:0;color:${MUTED}">اضغط الزر أدناه لاختيار كلمة مرور جديدة:</p>
       ${button(resetUrl, 'إعادة تعيين كلمة المرور')}
       <p style="margin:0;font-size:14px;color:${MUTED}">
         ينتهي الرابط خلال ساعة واحدة. إن لم يعمل الزر، انسخ هذا العنوان والصقه في المتصفح:
       </p>
       <p style="margin:8px 0 0;font-size:12px;direction:ltr;text-align:left;word-break:break-all;color:${BRAND}">${escapeHtml(resetUrl)}</p>
       ${note(
         `إن لم تطلب إعادة التعيين فتجاهل هذه الرسالة — كلمة مرورك الحالية تبقى كما هي.`,
       )}`,
      'رابط إعادة تعيين كلمة المرور صالح لساعة واحدة',
    ),
    text: [
      'وصلنا طلب إعادة تعيين كلمة المرور لحسابك في إترا.',
      `استخدم الرابط خلال ساعة واحدة: ${resetUrl}`,
      'إن لم تطلب ذلك فتجاهل هذه الرسالة.',
    ].join('\n\n'),
  };
}

/**
 * صياغة المدة بالعربية الصحيحة: المفرد والمثنّى بلا رقم («دقيقة»، «دقيقتان»)،
 * والجمع بصيغته حسب العدد. «2 دقيقتين» خطأ شائع يفضح أن النص مولَّد آلياً.
 */
function minutesLabel(n: number): string {
  if (n === 1) return 'دقيقة واحدة';
  if (n === 2) return 'دقيقتين';
  if (n <= 10) return `${n} دقائق`;
  return `${n} دقيقة`;
}

/** صف في جدول التفاصيل — عنوان رمادي وقيمة داكنة. */
export function row(label: string, value: string, ltr = false): string {
  return `<tr>
      <td style="padding:11px 0;border-bottom:1px solid ${BORDER};font-size:14px;color:${MUTED};white-space:nowrap">${escapeHtml(label)}</td>
      <td style="padding:11px 0;border-bottom:1px solid ${BORDER};font-size:14px;color:${INK};text-align:left;font-weight:600${ltr ? ';direction:ltr' : ''}">${escapeHtml(value)}</td>
    </tr>`;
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
      `<p style="margin:0 0 6px">أهلاً ${escapeHtml(params.fullName)}، شكراً لشرائك من إترا.</p>
       <p style="margin:0;color:${MUTED}">هذا ملخّص عمليتك:</p>

       <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 0;border-collapse:collapse">
         ${row('المشترى', params.description)}
         ${row('المبلغ', amount, true)}
         ${row('رقم العملية', params.paymentId, true)}
       </table>

       ${params.invoiceUrl ? button(params.invoiceUrl, 'عرض الفاتورة') : ''}
       <p style="margin:${params.invoiceUrl ? '0' : '22px 0 0'}">
         صار بإمكانك الدخول إلى ما اشتريته من لوحتك في إترا مباشرة.
       </p>`,
      `${amount} · ${params.description}`,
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
      `<p style="margin:0 0 6px">أهلاً ${escapeHtml(params.fullName)}، تم تجديد اشتراكك بنجاح.</p>

       <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 0;border-collapse:collapse">
         ${row('المبلغ', amount, true)}
         ${until ? row('سارٍ حتى', until, true) : ''}
       </table>

       <p style="margin:22px 0 0;color:${MUTED}">
         يمكنك إدارة الاشتراك أو إيقاف التجديد التلقائي من صفحة الاشتراكات في حسابك.
       </p>`,
      until ? `اشتراكك سارٍ حتى ${until}` : `تم تجديد اشتراكك بمبلغ ${amount}`,
    ),
    text: [
      `أهلاً ${params.fullName}، تم تجديد اشتراكك بمبلغ ${amount}.`,
      ...(until ? [`سارٍ حتى ${until}.`] : []),
    ].join('\n'),
  };
}

/**
 * تذكير بعملية شراء بدأت ولم تكتمل.
 *
 * ⚠️ الرسالة تُرسل مرة واحدة فقط لكل عملية. التذكير المتكرّر بشراء لم يتمّ
 * يُقرأ إلحاحاً لا خدمة، ويكلّف اشتراك البريد سمعته لدى مزوّدي البريد.
 */
/** «٤:٣٠ م» بتوقيت الرياض — الموعد الذي يتوقّف عنده رابط الدفع فعلاً. */
export function riyadhTime(date: Date): string {
  return new Intl.DateTimeFormat('ar', {
    timeZone: 'Asia/Riyadh',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    numberingSystem: 'latn',
  }).format(date);
}

/** The account page checks the payment and its link again when the buyer returns. */
export function abandonedCheckoutEmail(params: {
  to: string;
  fullName: string;
  description: string;
  resumeUrl: string;
  unsubscribeUrl: string;
}): MailMessage {
  const title = 'أكمل عمليتك في إترا';
  return {
    to: params.to,
    subject: `${title} — ${params.description}`,
    html: layout(
      title,
      `<p style="margin:0 0 12px">أهلاً ${escapeHtml(params.fullName)}، يمكنك مراجعة عملية شراء «${escapeHtml(params.description)}» في حسابك على إترا.</p>
       <p style="margin:0;color:${MUTED}">ستجد حالة العملية وخيارات الدفع المتاحة وقت فتح الصفحة.</p>
       ${button(params.resumeUrl, 'مراجعة عملية الشراء')}
       <p style="margin:0;font-size:13px"><a href="${escapeHtml(params.unsubscribeUrl)}">إيقاف التذكيرات</a></p>`,
      `راجع عملية شراء ${params.description} في حسابك`,
    ),
    text: [
      `أهلاً ${params.fullName}، يمكنك مراجعة عملية شراء «${params.description}» في حسابك على إترا.`,
      `مراجعة عملية الشراء: ${params.resumeUrl}`,
      `إيقاف التذكيرات: ${params.unsubscribeUrl}`,
    ].join('\n'),
  };
}

/** يصل المتقدّم عند قبول طلبه — ومعه رابط تعيين كلمة المرور لحسابه الجديد. */
export function mentorApplicationApprovedEmail(params: {
  to: string;
  fullName: string;
  setPasswordUrl: string;
}): MailMessage {
  const title = 'قُبل طلب انضمامك كمرشد في إترا';
  return {
    to: params.to,
    subject: `${title} 🎉`,
    html: layout(
      title,
      `<p style="margin:0 0 6px">أهلاً ${escapeHtml(params.fullName)}،</p>
       <p style="margin:0;color:${MUTED}">
         سعداء بانضمامك إلى مرشدي إترا. أنشأنا حسابك، ويبقى أن تختار كلمة مرورك
         للدخول إلى لوحة المرشد.
       </p>
       ${button(params.setPasswordUrl, 'تعيين كلمة المرور')}
       <p style="margin:0;font-size:14px;color:${MUTED}">
         ينتهي الرابط خلال ساعة واحدة. إن انتهى فاطلب رابطاً جديداً من صفحة
         «نسيت كلمة المرور» ببريدك هذا.
       </p>
       <p style="margin:8px 0 0;font-size:12px;direction:ltr;text-align:left;word-break:break-all;color:${BRAND}">${escapeHtml(params.setPasswordUrl)}</p>`,
      'قُبل طلبك — عيّن كلمة مرورك للدخول',
    ),
    text: [
      `أهلاً ${params.fullName}،`,
      'قُبل طلب انضمامك كمرشد في إترا، وأنشأنا حسابك.',
      `عيّن كلمة مرورك خلال ساعة: ${params.setPasswordUrl}`,
      'إن انتهى الرابط فاطلب رابطاً جديداً من صفحة «نسيت كلمة المرور».',
    ].join('\n\n'),
  };
}

/**
 * قبول طلب السفير. صاحب الحساب القائم يدخل كعادته، ومن قدّم بلا حساب أُنشئ له
 * حساب ويختار كلمة مروره من الرابط.
 */
export function ambassadorApplicationApprovedEmail(params: {
  to: string;
  fullName: string;
  setPasswordUrl?: string;
  dashboardUrl: string;
}): MailMessage {
  const title = 'مرحباً بك سفيراً لإترا';
  const action = params.setPasswordUrl
    ? button(params.setPasswordUrl, 'عيّن كلمة المرور وابدأ')
    : button(params.dashboardUrl, 'افتح لوحة السفير');
  return {
    to: params.to,
    subject: `${title} 🎉`,
    html: layout(
      title,
      `<p style="margin:0 0 6px">أهلاً ${escapeHtml(params.fullName)}،</p>
       <p style="margin:0;color:${MUTED}">
         قُبل طلب انضمامك لبرنامج سفراء إترا. رابطك الخاص جاهز في لوحة السفير،
         ومعه شرائح العمولة الشهرية ورسائل جاهزة للمشاركة.
       </p>
       ${params.setPasswordUrl ? `<p style="margin:12px 0 0;color:${MUTED}">أنشأنا لك حساباً ببريدك هذا — يبقى أن تختار كلمة مرورك (ينتهي الرابط خلال ساعة).</p>` : ''}
       ${action}`,
      'قُبل طلبك — رابطك جاهز',
    ),
    text: [
      `أهلاً ${params.fullName}،`,
      'قُبل طلب انضمامك لبرنامج سفراء إترا، ورابطك الخاص جاهز في لوحة السفير.',
      params.setPasswordUrl
        ? `عيّن كلمة مرورك خلال ساعة: ${params.setPasswordUrl}`
        : `لوحة السفير: ${params.dashboardUrl}`,
    ].join('\n\n'),
  };
}

/**
 * رد من إدارة إترا على سفير في «تواصل مع الإدارة». بلا نصّ الرسالة: المحادثة
 * خاصة، والبريد يدعو لفتحها فقط.
 */
export function ambassadorAdminReplyEmail(params: {
  to: string;
  fullName: string;
  url: string;
}): MailMessage {
  const title = 'رد جديد من إدارة إترا';
  return {
    to: params.to,
    subject: title,
    html: layout(
      title,
      `<p style="margin:0 0 6px">أهلاً ${escapeHtml(params.fullName)}،</p>
       <p style="margin:0;color:${MUTED}">
         وصلك رد من إدارة إترا في «تواصل مع الإدارة» داخل لوحة السفير.
       </p>
       ${button(params.url, 'افتح المحادثة')}`,
      'رد جديد على رسالتك',
    ),
    text: [
      `أهلاً ${params.fullName}،`,
      'وصلك رد من إدارة إترا في «تواصل مع الإدارة» داخل لوحة السفير.',
      `افتح المحادثة: ${params.url}`,
    ].join('\n\n'),
  };
}

export function ambassadorApplicationRejectedEmail(params: {
  to: string;
  fullName: string;
  reviewNote?: string | null;
}): MailMessage {
  const title = 'بخصوص طلب انضمامك لبرنامج سفراء إترا';
  const reason = params.reviewNote?.trim();
  return {
    to: params.to,
    subject: title,
    html: layout(
      title,
      `<p style="margin:0 0 6px">أهلاً ${escapeHtml(params.fullName)}،</p>
       <p style="margin:0;color:${MUTED}">
         شكراً لاهتمامك ببرنامج سفراء إترا. لم نتمكّن من قبول طلبك في هذه المرحلة.
       </p>
       ${reason ? note(escapeHtml(reason)) : ''}
       <p style="margin:16px 0 0;color:${MUTED}">
         يسعدنا أن تتقدّم مجدداً حين يكبر جمهورك أو تتّضح خطتك.
       </p>`,
      'تحديث بخصوص طلب الانضمام',
    ),
    text: [
      `أهلاً ${params.fullName}،`,
      'شكراً لاهتمامك ببرنامج سفراء إترا. لم نتمكّن من قبول طلبك في هذه المرحلة.',
      ...(reason ? [`الملاحظة: ${reason}`] : []),
      'يسعدنا أن تتقدّم مجدداً حين يكبر جمهورك أو تتّضح خطتك.',
    ].join('\n\n'),
  };
}

/** يصل المتقدّم عند الرفض. سبب الرفض يُذكر إن كتبه الأدمن. */
export function mentorApplicationRejectedEmail(params: {
  to: string;
  fullName: string;
  reviewNote?: string | null;
}): MailMessage {
  const title = 'بخصوص طلب انضمامك كمرشد في إترا';
  const reason = params.reviewNote?.trim();
  return {
    to: params.to,
    subject: `${title}`,
    html: layout(
      title,
      `<p style="margin:0 0 6px">أهلاً ${escapeHtml(params.fullName)}،</p>
       <p style="margin:0;color:${MUTED}">
         شكراً لاهتمامك بالانضمام إلى مرشدي إترا. لم نتمكّن من قبول طلبك في هذه
         المرحلة.
       </p>
       ${reason ? note(escapeHtml(reason)) : ''}
       <p style="margin:16px 0 0;color:${MUTED}">
         بابنا يبقى مفتوحاً — يسعدنا أن تتقدّم مجدداً حين تتغيّر خبرتك أو مجالك.
       </p>`,
      'تحديث بخصوص طلب الانضمام',
    ),
    text: [
      `أهلاً ${params.fullName}،`,
      'شكراً لاهتمامك بالانضمام إلى مرشدي إترا. لم نتمكّن من قبول طلبك في هذه المرحلة.',
      ...(reason ? [`الملاحظة: ${reason}`] : []),
      'يسعدنا أن تتقدّم مجدداً حين تتغيّر خبرتك أو مجالك.',
    ].join('\n\n'),
  };
}

export function certificateIssuedEmail(params: {
  to: string;
  fullName: string;
  courseTitle: string;
  certificateNumber: string;
  verifyUrl: string;
  pdfUrl: string;
}) {
  const title = 'شهادتك جاهزة';
  return {
    to: params.to,
    subject: `${title} 🎓`,
    html: layout(
      title,
      `<p>مبارك ${escapeHtml(params.fullName)}، أُصدرت شهادة إتمام معسكر <strong>${escapeHtml(params.courseTitle)}</strong>.</p>
       <p>رقم الشهادة: <strong>${escapeHtml(params.certificateNumber)}</strong></p>
       ${button(params.pdfUrl, 'تحميل الشهادة PDF')}
       <p><a href="${escapeHtml(params.verifyUrl)}">التحقق من صحة الشهادة</a></p>`,
      `شهادة ${params.courseTitle} مرفقة بهذه الرسالة`,
    ),
    text: `مبارك ${params.fullName}\nمعسكر: ${params.courseTitle}\nرقم الشهادة: ${params.certificateNumber}\nتحميل PDF: ${params.pdfUrl}\nالتحقق: ${params.verifyUrl}`,
  };
}

/**
 * إشعار مباشر من إدارة إترا لشخص بعينه — النسخة البريدية لما يصله داخل
 * المنصة وعلى جواله. النص من الأدمن فيُهرَّب، والأسطر تبقى كما كُتبت.
 */
export function directNotificationEmail(params: {
  to: string;
  fullName: string;
  title: string;
  message: string;
  url: string;
}): MailMessage {
  const paragraphs = params.message
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => `<p style="margin:0 0 12px;line-height:1.9">${escapeHtml(part).replace(/\n/g, '<br />')}</p>`)
    .join('');
  return {
    to: params.to,
    subject: params.title,
    html: layout(
      params.title,
      `<p style="margin:0 0 14px">أهلاً ${escapeHtml(params.fullName)}،</p>
       ${paragraphs}
       ${button(params.url, 'افتح إترا')}`,
      params.message.replace(/\s+/g, ' ').slice(0, 110),
    ),
    text: [`أهلاً ${params.fullName}،`, params.message, `افتح إترا: ${params.url}`].join('\n\n'),
  };
}
