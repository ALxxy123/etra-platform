/**
 * عزل بيئة معاينة «إرشاد إترا» (`GUIDANCE_PREVIEW=true`).
 *
 * المعاينة تفتح الإرشاد متجاوزةً مفتاح الإيقاف العام `guidance.service.enabled`، فهي
 * مقبولة فقط في بيئة لا تلمس أي مورد إنتاجي. الشروط **قوائم سماح لا قوائم
 * منع**: لا نكتب عنوان قاعدة الإنتاج في المستودع، بل نشترط أن تكون القاعدة
 * محلية أو مسموحة صراحةً — فالمضيف المجهول مرفوض افتراضياً.
 *
 * أي مخالفة ⇒ لا إقلاع. إعداد خاطئ يُكتشف عند التشغيل، لا بعد أن يدفع طالب
 * حقيقي في بيئة تجريبية أو تصل رسالة تجريبية إلى بريد عميل.
 */

/** مضيفات قاعدة البيانات المقبولة دائماً في المعاينة. */
export const LOCAL_DB_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'] as const;

export interface GuidancePreviewEnv {
  NODE_ENV: 'development' | 'production' | 'test';
  GUIDANCE_PREVIEW: boolean;
  GUIDANCE_PREVIEW_DB_HOSTS?: string;
  GUIDANCE_PREVIEW_R2_BUCKETS?: string;
  GUIDANCE_EMAIL_ALLOWLIST?: string;
  DATABASE_URL: string;
  PAYMENT_GATEWAY: 'mock' | 'moyasar' | 'streampay';
  TABBY_ENABLED: boolean;
  TABBY_MODE: 'sandbox' | 'live';
  R2_ENDPOINT?: string;
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_BUCKET_NAME?: string;
  R2_BUCKET?: string;
  SNDR_API_KEY?: string;
  RESEND_API_KEY?: string;
  MAIL_WEBHOOK_URL?: string;
  PASSWORD_RESET_DELIVERY_URL?: string;
  MESSAGE_CHANNEL_PROVIDER: 'none' | 'whatsapp';
}

/** قائمة مفصولة بفواصل ⇒ عناصر مصغّرة بلا فراغات. */
export function csvList(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

function databaseHost(url: string): string | null {
  try {
    const parsed = new URL(url);
    // PostgreSQL drivers can use these instead of the URL hostname. A local
    // hostname must not conceal a different connection destination.
    if (parsed.searchParams.has('host') || parsed.searchParams.has('hostaddr')) {
      return null;
    }
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * مخالفات عزل المعاينة. قائمة فارغة = البيئة معزولة (أو المعاينة مطفأة).
 * تُعاد كلها لا أولها: من يضبط بيئة جديدة يصلح الأخطاء دفعة واحدة.
 */
export function guidancePreviewViolations(env: GuidancePreviewEnv): string[] {
  if (!env.GUIDANCE_PREVIEW) return [];
  const violations: string[] = [];

  if (env.NODE_ENV === 'production') {
    violations.push('GUIDANCE_PREVIEW is not allowed when NODE_ENV=production');
  }

  const host = databaseHost(env.DATABASE_URL);
  const allowedHosts = [...LOCAL_DB_HOSTS, ...csvList(env.GUIDANCE_PREVIEW_DB_HOSTS)];
  if (!host || !allowedHosts.includes(host)) {
    violations.push(
      'DATABASE_URL host must be local or listed in GUIDANCE_PREVIEW_DB_HOSTS',
    );
  }

  if (env.PAYMENT_GATEWAY !== 'mock') {
    violations.push('PAYMENT_GATEWAY must be mock in guidance preview');
  }
  if (env.TABBY_ENABLED && env.TABBY_MODE !== 'sandbox') {
    violations.push('TABBY_MODE must be sandbox in guidance preview');
  }

  const r2Configured = Boolean(
    env.R2_ENDPOINT || env.R2_ACCOUNT_ID || env.R2_ACCESS_KEY_ID,
  );
  if (r2Configured) {
    const bucket = (env.R2_BUCKET_NAME ?? env.R2_BUCKET ?? '').trim().toLowerCase();
    if (!bucket || !csvList(env.GUIDANCE_PREVIEW_R2_BUCKETS).includes(bucket)) {
      violations.push(
        'R2 bucket must be listed in GUIDANCE_PREVIEW_R2_BUCKETS (or leave R2 unconfigured)',
      );
    }
  }

  const mailConfigured = Boolean(
    env.SNDR_API_KEY ||
      env.RESEND_API_KEY ||
      env.MAIL_WEBHOOK_URL ||
      env.PASSWORD_RESET_DELIVERY_URL,
  );
  if (mailConfigured && csvList(env.GUIDANCE_EMAIL_ALLOWLIST).length === 0) {
    violations.push(
      'GUIDANCE_EMAIL_ALLOWLIST is required when a mail provider is configured',
    );
  }

  if (env.MESSAGE_CHANNEL_PROVIDER !== 'none') {
    violations.push('MESSAGE_CHANNEL_PROVIDER must be none in guidance preview');
  }

  return violations;
}

/**
 * هل يُسمح بالإرسال إلى هذا العنوان؟ عنصر القائمة بريد كامل أو نطاق يبدأ بـ`@`.
 * بلا `*`: قائمة تسمح للجميع ليست قائمة سماح.
 */
export function isRecipientAllowed(to: string, allowlist: string[]): boolean {
  const address = (/<([^>]+)>/.exec(to)?.[1] ?? to).trim().toLowerCase();
  const at = address.lastIndexOf('@');
  if (at <= 0) return false;
  const domain = address.slice(at);
  return allowlist.some((entry) =>
    entry.startsWith('@') ? entry === domain : entry === address,
  );
}
