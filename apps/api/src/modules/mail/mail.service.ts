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

export type MailProviderName = 'sndr' | 'resend' | 'webhook';

const PROVIDER_LABEL: Record<MailProviderName, string> = {
  sndr: 'SNDR',
  resend: 'Resend',
  webhook: 'webhook البريد',
};

/** الترتيب الافتراضي: SNDR المعتمد أولاً، ثم Resend، ثم webhook العام. */
const DEFAULT_ORDER: MailProviderName[] = ['sndr', 'resend', 'webhook'];

/**
 * مدة تأجيل مزوّد بعد عطل على مستواه (5xx/429/مفتاح مرفوض/تعذّر الاتصال).
 * بدونها تنتظر كل رسالة مهلة المزوّد المعطّل (15 ثانية) قبل الانتقال للاحتياطي،
 * فيتأخر رمز الدخول على كل طالب. المؤجَّل يبقى في السلسلة لكن في آخرها.
 */
export const MAIL_PROVIDER_COOLDOWN_MS = 60_000;

/**
 * نتيجة محاولة مزوّد واحد:
 *  - sent: قبلها المزوّد.
 *  - rejected: رفضها صراحةً أو لم يصل الطلب أصلاً — لم تُرسل يقيناً، فالانتقال
 *    للمزوّد التالي آمن ولا يكرّر الرسالة.
 *  - uncertain: انقطع الاتصال بعد إرسال الطلب (مهلة، إعادة ضبط) — ربما قبلها.
 */
type Attempt =
  | { outcome: 'sent' }
  | { outcome: 'rejected'; providerDown: boolean }
  | { outcome: 'uncertain'; error: unknown };

/** أخطاء الاتصال التي تعني أن الطلب لم يغادر إلى المزوّد (DNS/رفض الاتصال). */
const NOT_SENT_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

function errorCode(error: unknown): string | undefined {
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
  const code = cause?.code ?? (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

function failedBeforeSending(error: unknown): boolean {
  const code = errorCode(error);
  return code !== undefined && NOT_SENT_CODES.has(code);
}

/** رفض على مستوى المزوّد (لا الرسالة): يستحق تأجيله دقيقة. */
function providerLevelStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 408 || status === 429 || status >= 500;
}

/**
 * سلسلة المزوّدين المهيّئين بالترتيب. `MAIL_PROVIDER_ORDER` (مثل `resend,sndr`)
 * يقدّم من يُذكر فيه، ثم يلحقه بقية المهيّئين بالترتيب الافتراضي — فتغيير
 * المزوّد الأساسي سطر بيئة لا تعديل كود، ولا يُسقط احتياطياً مهيّأً.
 */
export function mailProviderChain(get: (key: string) => string | undefined): MailProviderName[] {
  const configured = (name: MailProviderName) => {
    if (name === 'sndr') return Boolean(get('SNDR_API_KEY')?.trim());
    if (name === 'resend') return Boolean(get('RESEND_API_KEY')?.trim());
    return Boolean(get('MAIL_WEBHOOK_URL')?.trim() || get('PASSWORD_RESET_DELIVERY_URL')?.trim());
  };
  const preferred = (get('MAIL_PROVIDER_ORDER') ?? '')
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter((part): part is MailProviderName => (DEFAULT_ORDER as string[]).includes(part));
  return [...new Set([...preferred, ...DEFAULT_ORDER])].filter(configured);
}

/** وصف السلسلة للسجلات والتقارير: «SNDR ← Resend». */
export function describeMailChain(chain: MailProviderName[]): string {
  return chain.map((name) => PROVIDER_LABEL[name]).join(' ← ');
}

/**
 * إرسال البريد عبر سلسلة مزوّدين مع تحويل تلقائي:
 *  1. SNDR (SNDR_API_KEY) — المعتمد، ونطاق etra.sa موثّق عنده.
 *  2. Resend (RESEND_API_KEY) — واجهة HTTPS.
 *  3. Webhook عام (MAIL_WEBHOOK_URL) — لمن يربط مزوّده الخاص أو Zapier/n8n.
 * إن رفض مزوّد الرسالة أو تعذّر الوصول إليه انتقلنا للتالي. وبدون أي مزوّد لا
 * نُسقط العملية التجارية: نُسجّل تحذيراً ونُكمل، لأن فشل إرسال إيصال يجب ألا
 * يمنع إتمام شراء دُفع فعلاً.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  /** مزوّد ← وقت انتهاء تأجيله. حالة في الذاكرة لكل عملية، تُصفَّر بإعادة التشغيل. */
  private readonly cooldownUntil = new Map<MailProviderName, number>();

  constructor(private readonly config: ConfigService) {}

  get isConfigured(): boolean {
    return this.chain().length > 0;
  }

  /** Non-secret identity used by the admin correspondence preview and ledger. */
  get senderIdentity(): string {
    return this.chain()[0] === 'sndr' ? bareEmail(this.from()) : this.from();
  }

  private chain(): MailProviderName[] {
    return mailProviderChain((key) => this.config.get<string>(key));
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

  /** المؤجَّلون إلى آخر السلسلة، مع حفظ ترتيبهم. */
  private orderedForNow(chain: MailProviderName[]): MailProviderName[] {
    const now = Date.now();
    const cooling = (name: MailProviderName) => (this.cooldownUntil.get(name) ?? 0) > now;
    return [...chain.filter((name) => !cooling(name)), ...chain.filter(cooling)];
  }

  /**
   * true يعني قبول أحد المزوّدين.
   *
   * الحالة الملتبسة (انقطاع بعد إرسال الطلب): عامل الصندوق يطلب
   * `throwOnUncertain` لأن المزوّد ربما قبل الرسالة؛ فنرمي فوراً ولا ننتقل
   * لمزوّد آخر، كي لا تصل الرسالة مرتين. أما الإرسال المباشر (رمز الدخول،
   * إعادة التعيين، الإيصال) فلا إعادة له لاحقاً، فننتقل للتالي: نسخة مكرّرة
   * محتملة أهون من طالب عالق خارج حسابه.
   */
  async send(message: MailMessage, options: { throwOnUncertain?: boolean } = {}): Promise<boolean> {
    if (!this.previewAllows(message.to)) {
      this.logger.warn(
        `معاينة الإرشاد: أُسقطت رسالة «${message.subject}» — المستلم خارج GUIDANCE_EMAIL_ALLOWLIST`,
      );
      return false;
    }

    const chain = this.orderedForNow(this.chain());
    if (chain.length === 0) {
      this.logger.warn(
        `لا مزوّد بريد مهيّأ — لم تُرسل رسالة «${message.subject}» إلى ${message.to}. ` +
          'اضبط SNDR_API_KEY أو RESEND_API_KEY أو MAIL_WEBHOOK_URL.',
      );
      return false;
    }

    const failed: MailProviderName[] = [];
    for (const [index, name] of chain.entries()) {
      const attempt = await this.attempt(name, message);
      if (attempt.outcome === 'sent') {
        this.cooldownUntil.delete(name);
        if (failed.length > 0) {
          this.logger.warn(
            `تحويل البريد: أُرسلت «${message.subject}» عبر ${PROVIDER_LABEL[name]} ` +
              `بعد فشل ${describeMailChain(failed)}`,
          );
        }
        return true;
      }
      failed.push(name);
      const hasNext = index < chain.length - 1;
      if (attempt.outcome === 'uncertain') {
        this.cooldownUntil.set(name, Date.now() + MAIL_PROVIDER_COOLDOWN_MS);
        if (options.throwOnUncertain) throw attempt.error;
        this.logger.error(
          `تعذّر الاتصال بـ${PROVIDER_LABEL[name]}: ${String(attempt.error)}` +
            (hasNext ? ' — ننتقل للمزوّد الاحتياطي' : ''),
        );
        continue;
      }
      if (attempt.providerDown) {
        this.cooldownUntil.set(name, Date.now() + MAIL_PROVIDER_COOLDOWN_MS);
      }
      if (hasNext) this.logger.warn(`ننتقل من ${PROVIDER_LABEL[name]} إلى المزوّد الاحتياطي`);
    }

    this.logger.error(
      `فشل كل مزوّدي البريد (${describeMailChain(failed)}) — ` +
        `لم تُرسل «${message.subject}» إلى ${message.to}`,
    );
    return false;
  }

  private attempt(name: MailProviderName, message: MailMessage): Promise<Attempt> {
    if (name === 'sndr') {
      return this.sendViaSndr(this.config.get<string>('SNDR_API_KEY')!.trim(), message);
    }
    if (name === 'resend') {
      return this.sendViaResend(this.config.get<string>('RESEND_API_KEY')!.trim(), message);
    }
    const webhook =
      this.config.get<string>('MAIL_WEBHOOK_URL')?.trim() ||
      this.config.get<string>('PASSWORD_RESET_DELIVERY_URL')!.trim();
    return this.sendViaWebhook(webhook, message);
  }

  /** يحوّل استثناء fetch إلى نتيجة: لم يغادر الطلب ⇒ مرفوض يقيناً، وإلا ملتبس. */
  private networkFailure(error: unknown): Attempt {
    return failedBeforeSending(error)
      ? { outcome: 'rejected', providerDown: true }
      : { outcome: 'uncertain', error };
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
  private async sendViaSndr(apiKey: string, message: MailMessage): Promise<Attempt> {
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
        return { outcome: 'rejected', providerDown: providerLevelStatus(res.status) };
      }
      return { outcome: 'sent' };
    } catch (error) {
      return this.networkFailure(error);
    }
  }

  private async sendViaResend(apiKey: string, message: MailMessage): Promise<Attempt> {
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
        return { outcome: 'rejected', providerDown: providerLevelStatus(res.status) };
      }
      return { outcome: 'sent' };
    } catch (error) {
      return this.networkFailure(error);
    }
  }

  private async sendViaWebhook(url: string, message: MailMessage): Promise<Attempt> {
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
        return { outcome: 'rejected', providerDown: providerLevelStatus(res.status) };
      }
      return { outcome: 'sent' };
    } catch (error) {
      return this.networkFailure(error);
    }
  }
}
