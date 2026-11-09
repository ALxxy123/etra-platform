import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BRAND } from '@etra/constants';
import { csvList, isRecipientAllowed } from '../../config/guidance-preview';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: Array<{
    filename: string;
    content: Uint8Array | Buffer;
    contentType: string;
  }>;
}

function encodedAttachments(message: MailMessage) {
  return message.attachments?.map((attachment) => ({
    filename: attachment.filename,
    content: Buffer.from(attachment.content).toString('base64'),
    content_type: attachment.contentType,
  }));
}

/**
 * يستخرج البريد المجرّد من صيغة `الاسم <a@b.c>`. بعض المزوّدين (SNDR) يقبل
 * البريد وحده ويرفض الصيغة المركّبة.
 */
function bareEmail(value: string): string {
  return /<([^>]+)>/.exec(value)?.[1]?.trim() ?? value.trim();
}

/**
 * إرسال البريد عبر مزوّد واحد من اثنين حسب البيئة:
 *  1. Resend (RESEND_API_KEY) — واجهة HTTPS، لا حاجة لـSMTP.
 *  2. Webhook عام (MAIL_WEBHOOK_URL) — لمن يربط مزوّده الخاص أو Zapier/n8n.
 * وبدون أيٍّ منهما لا نُسقط العملية التجارية: نُسجّل تحذيراً ونُكمل، لأن فشل
 * إرسال إيصال يجب ألا يمنع إتمام شراء دُفع فعلاً.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly config: ConfigService) {}

  get isConfigured(): boolean {
    return ['SNDR_API_KEY', 'RESEND_API_KEY', 'MAIL_WEBHOOK_URL', 'PASSWORD_RESET_DELIVERY_URL']
      .some((key) => Boolean(this.config.get<string>(key)?.trim()));
  }

  /** Non-secret identity used by the admin correspondence preview and ledger. */
  get senderIdentity(): string {
    return this.config.get<string>('SNDR_API_KEY')?.trim() ? bareEmail(this.from()) : this.from();
  }

  /**
   * المُرسِل. الاحتياطي على نطاق إترا الموثَّق لدى المزوّد، لا على صندوق
   * `onboarding@resend.dev` التجريبي: ذاك يسلّم للمالك وحده، فرسالة إعادة تعيين
   * كلمة المرور لا تصل صاحبها إن غاب `MAIL_FROM` — وهو فشل صامت.
   *
   * واسم العرض بالعربية: هو ما يقرؤه المستلم في صندوقه.
   */
  private from(): string {
    return (
      this.config.get<string>('MAIL_FROM')?.trim() ||
      this.config.get<string>('PASSWORD_RESET_FROM')?.trim() ||
      `${BRAND.nameAr} <no-reply@${BRAND.origin.replace(/^https?:\/\//, '')}>`
    );
  }

  /**
   * true يعني قبول المزوّد. عامل الصندوق يطلب رمي أخطاء الاتصال لأن
   * المزوّد ربما قبل الرسالة قبل انقطاع الرد؛ فلا تُعاد تلقائياً.
   */
  async send(message: MailMessage, options: { throwOnUncertain?: boolean } = {}): Promise<boolean> {
    if (!this.previewAllows(message.to)) {
      this.logger.warn(
        `معاينة الإرشاد: أُسقطت رسالة «${message.subject}» — المستلم خارج GUIDANCE_EMAIL_ALLOWLIST`,
      );
      return false;
    }

    const sndrKey = this.config.get<string>('SNDR_API_KEY')?.trim();
    if (sndrKey) return this.sendViaSndr(sndrKey, message, options.throwOnUncertain);

    const resendKey = this.config.get<string>('RESEND_API_KEY')?.trim();
    if (resendKey) return this.sendViaResend(resendKey, message, options.throwOnUncertain);

    const webhook =
      this.config.get<string>('MAIL_WEBHOOK_URL')?.trim() ||
      this.config.get<string>('PASSWORD_RESET_DELIVERY_URL')?.trim();
    if (webhook) return this.sendViaWebhook(webhook, message, options.throwOnUncertain);

    this.logger.warn(
      `لا مزوّد بريد مهيّأ — لم تُرسل رسالة «${message.subject}» إلى ${message.to}. ` +
        'اضبط RESEND_API_KEY أو MAIL_WEBHOOK_URL.',
    );
    return false;
  }

  /**
   * بيئة معاينة الإرشاد معزولة: لا بريد إلا لقائمة السماح. خارج المعاينة لا
   * قيد. الحارس هنا لا في كل مُرسِل — كل بريد المنصة يمرّ بهذه الدالة.
   */
  private previewAllows(to: string): boolean {
    if (String(this.config.get('GUIDANCE_PREVIEW')) !== 'true') return true;
    return isRecipientAllowed(
      to,
      csvList(this.config.get<string>('GUIDANCE_EMAIL_ALLOWLIST')),
    );
  }

  /**
   * SNDR (sndr.sh) — المزوّد المعتمد لإترا، ونطاق etra.sa موثّق عنده
   * (SPF/DKIM/DMARC).
   *
   * تفاصيل الواجهة اكتُشفت بالفحص المباشر لأنها غير موثّقة علناً:
   *   - الإرسال على `POST /v1/send` لا `/emails` (الأخير يرد `invalid token`
   *     مضلِّلاً حتى بمفتاح صحيح، و`POST /v1/emails` يرد 405).
   *   - `to` مصفوفة لا نصاً.
   *   - `from` **بريد مجرّد**: صيغة `الاسم <bريد>` تُرفض بـ
   *     `field "from" failed validation rule "email"`.
   */
  private async sendViaSndr(
    apiKey: string,
    message: MailMessage,
    throwOnUncertain = false,
  ): Promise<boolean> {
    try {
      const payload = {
        from: bareEmail(this.from()),
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        ...(message.attachments?.length ? { attachments: encodedAttachments(message) } : {}),
      };
      let res = await fetch('https://api.sndr.sh/v1/send', {
        method: 'POST',
        signal: AbortSignal.timeout(15_000),
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok && message.attachments?.length) {
        const rejection = (await res.text()).slice(0, 300);
        this.logger.warn(`SNDR رفض مرفق الشهادة (${res.status}): ${rejection} — ستُرسل الرسالة برابط التحميل فقط`);
        const { attachments: _attachments, ...withoutAttachments } = payload;
        res = await fetch('https://api.sndr.sh/v1/send', {
          method: 'POST',
          signal: AbortSignal.timeout(15_000),
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify(withoutAttachments),
        });
      }
      if (!res.ok) {
        this.logger.error(
          `SNDR رفض الرسالة (${res.status}): ${(await res.text()).slice(0, 300)}`,
        );
        return false;
      }
      return true;
    } catch (error) {
      if (throwOnUncertain) throw error;
      this.logger.error(`تعذّر الاتصال بـSNDR: ${String(error)}`);
      return false;
    }
  }

  private async sendViaResend(
    apiKey: string,
    message: MailMessage,
    throwOnUncertain = false,
  ): Promise<boolean> {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(15_000),
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from: this.from(),
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
          ...(message.attachments?.length ? { attachments: encodedAttachments(message) } : {}),
        }),
      });
      if (!res.ok) {
        this.logger.error(
          `Resend رفض الرسالة (${res.status}): ${(await res.text()).slice(0, 200)}`,
        );
        return false;
      }
      return true;
    } catch (error) {
      if (throwOnUncertain) throw error;
      this.logger.error(`تعذّر الاتصال بـResend: ${String(error)}`);
      return false;
    }
  }

  private async sendViaWebhook(
    url: string,
    message: MailMessage,
    throwOnUncertain = false,
  ): Promise<boolean> {
    const token =
      this.config.get<string>('MAIL_WEBHOOK_TOKEN') ??
      this.config.get<string>('PASSWORD_RESET_DELIVERY_TOKEN');
    try {
      const res = await fetch(url, {
        method: 'POST',
        signal: AbortSignal.timeout(15_000),
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          from: this.from(),
          ...message,
          ...(message.attachments?.length ? { attachments: encodedAttachments(message) } : {}),
        }),
      });
      if (!res.ok) {
        this.logger.error(`webhook البريد رفض الرسالة (${res.status})`);
        return false;
      }
      return true;
    } catch (error) {
      if (throwOnUncertain) throw error;
      this.logger.error(`تعذّر الاتصال بـwebhook البريد: ${String(error)}`);
      return false;
    }
  }
}
