import { z } from 'zod';
import { guidancePreviewViolations } from './guidance-preview';
import { livekitEndpoint } from './livekit-endpoint';

/**
 * مخطط متغيرات البيئة. يُتحقق منه عند الإقلاع — الفشل المبكر أفضل من الفشل المتأخر.
 */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),
  PORT: z.coerce.number().default(4000),
  NETWORK_LIVE_ENABLED: z.enum(['true', 'false']).default('false'),
  NETWORK_LIVE_AGENT_URL: z.string().url().refine(value => {
    const url = new URL(value);
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  }, 'Cisco agent must use loopback or an SSH tunnel').default('http://127.0.0.1:5081'),
  NETWORK_LIVE_AGENT_TOKEN: z.string().min(32).optional(),
  NETWORK_LIVE_SSH_HOST: z.string().regex(/^[a-zA-Z0-9.-]+$/).optional(),
  NETWORK_LIVE_SSH_PORT: z.coerce.number().int().min(1).max(65535).default(22),
  NETWORK_LIVE_SSH_USER: z.string().regex(/^[a-z_][a-z0-9_-]{0,31}$/).optional(),
  NETWORK_LIVE_SSH_PRIVATE_KEY_B64: z.string().min(100).optional(),
  NETWORK_LIVE_SSH_HOST_KEY: z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}=?$/).optional(),
  LIVE_CLASSROOM_ENABLED: z.enum(['true', 'false']).default('false'),
  BOOTCAMP_SEAT_ORDERS_ENABLED: z.enum(['true', 'false']).default('false'),
  LIVE_CLASSROOM_ACCESS_MODE: z.enum(['allowlist', 'staff']).default('allowlist'),
  LIVE_CLASSROOM_TEST_USER_IDS: z.string().default(''),
  LIVEKIT_URL: z.string().optional(),
  LIVEKIT_API_KEY: z.string().optional(),
  LIVEKIT_API_SECRET: z.string().optional(),
  // Independent meetings reuse the classroom switch; guests need their own opt-in.
  LIVE_MEETING_GUESTS_ENABLED: z.enum(['true', 'false']).default('false'),
  // Conservative ceilings for the unmeasured SFU (see docs/live-classroom-phase2.md).
  LIVE_CLASSROOM_MAX_PARTICIPANTS: z.string().regex(/^\d+$/).optional(),
  LIVE_MEETING_MAX_PARTICIPANTS: z.string().regex(/^\d+$/).optional(),
  LIVE_MAX_CONCURRENT_ROOMS: z.string().regex(/^\d+$/).optional(),
  LIVE_ROOM_RETENTION_DAYS: z.string().regex(/^\d+$/).optional(),
  DATABASE_URL: z.string().url(),
  // شهادة CA لخادم القاعدة (PEM أو base64 منه) — تفعّل التحقق من الخادم بدل
  // `sslmode=no-verify`. انظر `database/database-tls.ts`.
  DATABASE_CA_CERT: z.string().optional(),

  // مساعد خدمة العملاء الداخلي — مغلق افتراضياً ولا يرسل واتساب.
  AI_SUPPORT_MODE: z.enum(['off', 'test']).default('off'),
  LEARNING_AI_ENABLED: z.enum(['true', 'false']).default('false'),
  LEARNING_AI_OPENROUTER_KEY: z.preprocess(
    (value) => (typeof value === 'string' && !value.trim() ? undefined : value),
    z.string().trim().min(10).optional(),
  ),
  OPENROUTER_API_KEY: z.preprocess(
    (value) => (typeof value === 'string' && !value.trim() ? undefined : value),
    z.string().trim().min(10).optional(),
  ),
  OPENROUTER_MODEL: z
    .enum(['openai/gpt-4.1-mini'])
    .default('openai/gpt-4.1-mini'),
  AI_SUPPORT_MAX_COMPLETION_TOKENS: z.coerce
    .number()
    .int()
    .min(128)
    .max(1000)
    .default(500),
  AI_SUPPORT_MAX_TOOL_CALLS: z.coerce.number().int().min(1).max(5).default(3),
  AI_SUPPORT_MAX_TURNS: z.coerce.number().int().min(2).max(4).default(3),
  AI_SUPPORT_REQUEST_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(30_000)
    .default(15_000),
  AI_SUPPORT_CONVERSATION_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(60_000)
    .default(30_000),

  // Auth
  JWT_ACCESS_SECRET: z.string().min(16),
  // تاريخي: كانت رموز التجديد JWT. اليوم رموز التجديد عشوائية مُخزَّنة
  // مُجزَّأة (sha256) في القاعدة — المتغيّر مقبول للتوافق مع النشر القديم
  // لكنه غير مستخدم.
  JWT_REFRESH_SECRET: z.string().min(16).optional(),
  ADMIN_BOOTSTRAP_TOKEN: z.string().min(12).optional(),

  // Redis (BullMQ + cache) — معطّل افتراضياً محلياً
  REDIS_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  REDIS_URL: z.string().url().optional(),

  // CORS — أصل الواجهة. **قيمة واحدة**: عشر خدمات تبني منه روابط بريد وشهادات
  // وإعادة توجيه بعد الدفع، فقائمة مفصولة بفواصل كانت ستنتج روابط مكسورة
  // بصمت. الأصول الإضافية المسموح بها في CORS مكانها المتغيّر التالي.
  WEB_ORIGIN: z.string().url().default('http://localhost:3000'),

  // أصول إضافية تُقبل في CORS وحدها (مثل نطاق www بجانب النطاق الأساسي).
  // مفصولة بفواصل. لا تُستخدم في بناء أي رابط.
  EXTRA_CORS_ORIGINS: z
    .string()
    .refine(
      (value) =>
        value
          .split(',')
          .map((entry) => entry.trim())
          .filter(Boolean)
          .every((entry) => URL.canParse(entry)),
      { message: 'must be a comma-separated list of URLs' },
    )
    .optional(),

  // عدد الوسطاء الموثوقين أمام الخادم (أو قائمة شبكاتهم) — يُحدّد `req.ip`
  // الذي يعدّ عليه حدّ المعدّل. `true` مرفوض. انظر `config/trust-proxy.ts`.
  TRUST_PROXY: z.string().optional(),

  // نطاقات إضافية تُسمح في CSP بلا إعادة نشر (فواصل أو مسافات). تُستخدم حين
  // يُضاف نطاق صور أو إطارات جديد لمحتوى قائم.
  CSP_IMG_HOSTS: z.string().optional(),
  CSP_CONNECT_HOSTS: z.string().optional(),
  CSP_FRAME_HOSTS: z.string().optional(),

  // البريد: SNDR وResend وwebhook عام. كل مهيّأ منها يدخل سلسلة تحويل تلقائي:
  // إن رفض الأول الرسالة أو تعطّل أُرسلت عبر التالي. بدون أيٍّ منها لا تُرسل رسائل.
  SNDR_API_KEY: z.string().optional(),
  // ترتيب السلسلة، مثل "resend,sndr" لجعل Resend الأساسي. غير المذكور يلحق بالترتيب الافتراضي.
  MAIL_PROVIDER_ORDER: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  MAIL_FROM: z.string().optional(),
  LIFECYCLE_MODE: z.enum(['off', 'dry-run', 'live']).default('off'),
  LIFECYCLE_UNSUBSCRIBE_SECRET: z.string().min(32).optional(),
  MAIL_WEBHOOK_URL: z.string().url().optional(),
  MAIL_WEBHOOK_TOKEN: z.string().min(8).optional(),

  // Password reset delivery webhook. The webhook receives the email payload.
  PASSWORD_RESET_URL: z.string().url().optional(),
  PASSWORD_RESET_DELIVERY_URL: z.string().url().optional(),
  PASSWORD_RESET_DELIVERY_TOKEN: z.string().min(8).optional(),
  PASSWORD_RESET_FROM: z.string().optional(),

  // Public API URL used in generated payment links. Include /api.
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000/api'),

  // تسجيل الدخول عبر قوقل — بدونهما يُعطَّل الزر ويرجع المسار 503
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_CALLBACK_URL: z.string().url().optional(),

  // تكامل Discord — بدونها يبقى التكامل خاملاً ولا يتأثر الدفع ولا التسجيل.
  // المعرّفات Snowflake **نصوص** (تتجاوز دقّة Number) فلا تحويل رقمي.
  // السرّان (CLIENT_SECRET وBOT_TOKEN) للخادم وحده: لا يُطبعان ولا يصلان الواجهة.
  // نصوص حرّة عمداً: قيمة معطوبة تُعطّل التكامل وحده (`DiscordApiClient`
  // يتحقق منها) بدل أن تُسقط إقلاع الخادم كله.
  DISCORD_CLIENT_ID: z.string().optional(),
  DISCORD_CLIENT_SECRET: z.string().optional(),
  DISCORD_BOT_TOKEN: z.string().optional(),
  DISCORD_GUILD_ID: z.string().optional(),
  DISCORD_REDIRECT_URI: z.string().optional(),

  // Payments
  PAYMENT_GATEWAY: z.enum(['mock', 'moyasar', 'streampay']).default('mock'),

  // Moyasar
  MOYASAR_SECRET_KEY: z.string().optional(),
  MOYASAR_WEBHOOK_SECRET: z.string().optional(),

  // StreamPay (streampay.sa) — x-api-key = base64("API_KEY:API_SECRET")
  STREAMPAY_API_KEY: z.string().optional(),
  STREAMPAY_API_SECRET: z.string().optional(),
  STREAMPAY_WEBHOOK_SECRET: z.string().optional(),
  STREAMPAY_API_BASE: z.string().url().optional(),

  // تابي (tabby.sa) — تقسيط اختياري بجانب البطاقة. مطفأ ما لم يُضبط
  // `TABBY_ENABLED=true` صراحةً، ولو وُجدت المفاتيح.
  TABBY_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  // يجب أن يطابق بادئة المفاتيح: sandbox ⇐ sk_test_/pk_test_، وlive ⇐ غيرها.
  TABBY_MODE: z.enum(['sandbox', 'live']).default('sandbox'),
  // في الوضع التجريبي: من يرى تابي (بريد الحساب، فواصل). `*` للجميع — خارج
  // الإنتاج وحده. في الوضع الحيّ لا أثر لها.
  TABBY_QA_EMAILS: z.string().optional(),
  TABBY_SECRET_KEY: z.string().optional(),
  // عامّ بطبيعته: يُسلَّم للواجهة لبناء نافذة «اعرف المزيد».
  TABBY_PUBLIC_KEY: z.string().optional(),
  TABBY_MERCHANT_CODE: z.string().default('ETRA'),
  // قيمة الترويسة التي تُسجَّل مع الـwebhook (`scripts/tabby-webhook.mjs`).
  TABBY_WEBHOOK_SECRET: z.string().optional(),
  TABBY_API_BASE: z.string().url().default('https://api.tabby.sa'),

  // Bunny.net
  BUNNY_STREAM_LIBRARY_ID: z.string().optional(),
  BUNNY_STREAM_API_KEY: z.string().optional(),
  /*
   * مفتاح توقيع روابط التشغيل (Token Authentication في لوحة Bunny Stream).
   * بدونه يُسلَّم رابط التضمين الخام — وهو يعمل لأي شخص وإلى الأبد، فمشترٍ
   * واحد يكفي لتوزيع كل فيديوهات المعسكر. اختياري كي لا يتعطّل التشغيل قبل
   * تفعيل الميزة من اللوحة، لا لأن الاستغناء عنه مقبول.
   */
  BUNNY_STREAM_TOKEN_KEY: z.string().optional(),

  /*
   * مقاطع الدروس على CranL Storage (S3) — حاوية خاصة منفصلة عن R2 المرفقات.
   *
   * `VIDEO_STORAGE_PROVIDER` يختار مزوّد **الرفعات الجديدة** وحدها؛ كل مقطع
   * يحمل مزوّده في سجلّه، فمقاطع Bunny القديمة تعمل كما هي أيّاً كانت القيمة.
   * الافتراضي `bunny` = سلوك اليوم بلا تغيير حتى تُضبط المفاتيح عمداً.
   * ونقص المفاتيح مع `cranl_s3` لا يُسقط الإقلاع: الرفع يعلن نفسه «غير مفعَّل».
   */
  VIDEO_STORAGE_PROVIDER: z.enum(['bunny', 'cranl_s3']).default('bunny'),
  VIDEO_S3_ENDPOINT: z.string().url().optional(),
  VIDEO_S3_BUCKET: z.string().optional(),
  VIDEO_S3_REGION: z.string().default('auto'),
  VIDEO_S3_ACCESS_KEY_ID: z.string().optional(),
  VIDEO_S3_SECRET_ACCESS_KEY: z.string().optional(),
  // R2/CranL يقبلان الشكلين؛ path-style يُبقي أصل CSP واحداً لكل حاوية.
  VIDEO_S3_FORCE_PATH_STYLE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  /*
   * `hls`: يمرّ المقطع بعامل الترميز (`video-worker`) قبل أن يُراجَع.
   * `direct`: بلا عامل — يُشغَّل الأصل نفسه (MP4/WebM فقط) برابط خاص مؤقت.
   */
  VIDEO_PROCESSING_MODE: z.enum(['hls', 'direct']).default('hls'),
  // مفتاح توقيع جلسات المشاهدة. بدونه يُشتقّ من JWT_ACCESS_SECRET بـHKDF.
  VIDEO_PLAYBACK_SECRET: z.string().min(32).optional(),
  // مفتاح تشفير أسرار التحقق بخطوتين (TOTP) في القاعدة. بدونه يُشتقّ من
  // JWT_ACCESS_SECRET بـHKDF — فاضبطه **قبل** تدوير JWT_ACCESS_SECRET، وإلا
  // تعذّر فكّ الأسرار المخزَّنة ولزم أصحابَها رموزُ الاسترداد.
  TOTP_ENCRYPTION_KEY: z.string().min(32).optional(),
  // عامل الترميز — تُقرأ في عملية `video-worker` وحدها.
  VIDEO_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(1),
  VIDEO_WORKER_TMP_DIR: z.string().optional(),
  VIDEO_WORKER_JOB_TIMEOUT_MINUTES: z.coerce
    .number()
    .int()
    .min(5)
    .max(360)
    .default(120),
  VIDEO_WORKER_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  VIDEO_FFMPEG_PATH: z.string().optional(),
  VIDEO_FFPROBE_PATH: z.string().optional(),
  VIDEO_FFMPEG_THREADS: z.coerce.number().int().min(0).max(32).default(0),
  VIDEO_FFMPEG_PRESET: z
    .enum(['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium'])
    .default('veryfast'),

  // Cloudflare R2 — عنوان S3 للتوقيع والرفع، ونطاق مخصّص لعرض الملفات.
  // خلطهما عطل شائع: الروابط الموقّعة لا تعمل عبر النطاق المخصّص.
  R2_ENDPOINT: z.string().url().optional(),
  // بديل لـR2_ENDPOINT حين يُعرف معرّف الحساب وحده
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET_NAME: z.string().optional(),
  R2_BUCKET: z.string().optional(),
  // النطاق الذي يفتحه الطالب (مثل https://files.etra.sa)
  R2_PUBLIC_URL: z.string().url().optional(),
  R2_PUBLIC_BASE_URL: z.string().url().optional(),

  // اسم البائع في الفاتورة. إترا معفاة من ضريبة القيمة المضافة، فلا رقم
  // ضريبي ولا نسبة ولا رمز QR نظامي.
  INVOICE_SELLER_NAME: z.string().optional(),

  // قناة الرسائل خارج المنصّة. الافتراضي `none`: قناة نشطة بلا قصد ترسل
  // إلى أرقام حقيقية وتكلّف مالاً.
  MESSAGE_CHANNEL_PROVIDER: z.enum(['none', 'whatsapp']).default('none'),
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_ID: z.string().optional(),
  WHATSAPP_TEMPLATE_LANG: z.string().optional(),
  WHATSAPP_TEMPLATE_CHECKOUT_FOLLOWUP: z.string().optional(),

  // مراقبة الأخطاء — بلا DSN تُعطَّل المراقبة كلياً بلا أي أثر على التشغيل
  SENTRY_DSN: z.string().url().optional(),
  SENTRY_ENVIRONMENT: z.string().optional(),
  SENTRY_RELEASE: z.string().optional(),
  SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).optional(),

  // Meilisearch
  MEILI_HOST: z.string().url().optional(),
  MEILI_MASTER_KEY: z.string().optional(),

  // معاينة «إرشاد إترا» الداخلية — تتجاوز مفتاح الإيقاف `guidance.service.enabled`،
  // فلا تُقبل إلا في بيئة معزولة عن كل مورد إنتاجي (`config/guidance-preview.ts`).
  GUIDANCE_PREVIEW: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  // مضيفات قاعدة إضافية مسموحة في المعاينة (فواصل) — المحلية مسموحة دائماً.
  GUIDANCE_PREVIEW_DB_HOSTS: z.string().optional(),
  // حاويات R2 التجريبية المسموحة في المعاينة (فواصل).
  GUIDANCE_PREVIEW_R2_BUCKETS: z.string().optional(),
  // في المعاينة لا يُرسل بريد إلا لهذه العناوين أو النطاقات (`@example.com`).
  GUIDANCE_EMAIL_ALLOWLIST: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

/**
 * متغيّر بيئة فارغ = معطّل لا قيمة. لوحات النشر (CranL) تُفرّغ المتغيّر ولا
 * تحذفه، و`z.string().url().optional()` يرفض `""` — فمتغيّر اختياري فُرّغ كان
 * يُسقط إقلاع الخادم كله. الحذف قبل التحقق يعيد المفتاح إلى حالة «غير مضبوط»
 * فتسري قيمته الافتراضية.
 */
function dropEmpty(config: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (typeof value === 'string' && value.trim() === '') continue;
    out[key] = value;
  }
  return out;
}

export function validateEnv(config: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(dropEmpty(config));
  if (!parsed.success) {
    throw new Error(
      `❌ Invalid environment variables:\n${JSON.stringify(
        parsed.error.flatten().fieldErrors,
        null,
        2,
      )}`,
    );
  }

  /*
   * وضع تجربة المساعد داخلي: يستدعي مزوداً مدفوعاً ويجيب من كتالوج حيّ. المخطط
   * يملأ NODE_ENV الغائب بـ`development`، فنفحص القيمة الأصلية المعلنة: لا يُقبل
   * `test` إلا مع `NODE_ENV=development` أو `test` صريحاً، فيسقط الغياب والفراغ
   * والإنتاج بلا متغيّر استثناء. التفعيل المراقَب مرحلة لاحقة منفصلة.
   */
  if (parsed.data.AI_SUPPORT_MODE === 'test') {
    const declared = config.NODE_ENV;
    if (declared !== 'development' && declared !== 'test') {
      throw new Error(
        '❌ Invalid environment variables:\nAI_SUPPORT_MODE=test requires NODE_ENV to be explicitly "development" or "test"',
      );
    }
  }

  if (parsed.data.NODE_ENV === 'production') {
    if (parsed.data.PAYMENT_GATEWAY !== 'streampay') {
      throw new Error(
        '❌ Invalid environment variables:\nPAYMENT_GATEWAY must be streampay in production',
      );
    }

    for (const key of [
      'STREAMPAY_API_KEY',
      'STREAMPAY_API_SECRET',
      'STREAMPAY_WEBHOOK_SECRET',
    ] as const) {
      if (!parsed.data[key]) {
        throw new Error(
          `❌ Invalid environment variables:\n${key} is required in production`,
        );
      }
    }

    /*
     * تابي اختياري، لكن نصفه أسوأ من غيابه: مفتاح سرّي بلا سرّ webhook يفتح
     * جلسات تُدفع ثم تُرفض إشعاراتها كلها، فيتعلّق التأكيد على المزامنة وحدها.
     */
    if (parsed.data.TABBY_ENABLED) {
      for (const key of [
        'TABBY_SECRET_KEY',
        'TABBY_PUBLIC_KEY',
        'TABBY_WEBHOOK_SECRET',
      ] as const) {
        if (!parsed.data[key]) {
          throw new Error(
            `❌ Invalid environment variables:\n${key} is required when TABBY_ENABLED=true`,
          );
        }
      }
      /*
       * مفاتيح الاختبار على الإنتاج مقبولة لفحص تابي — لا لعامة الطلاب:
       * طالبٌ يُكمل دفعة تجريبية يظنّ أنه دفع ولم يُحصَّل منه شيء.
       */
      if (
        parsed.data.TABBY_MODE === 'sandbox' &&
        tabbyQaEmails(parsed.data.TABBY_QA_EMAILS).filter((e) => e !== '*')
          .length === 0
      ) {
        throw new Error(
          '❌ Invalid environment variables:\nTABBY_QA_EMAILS must list the QA accounts (no "*") when TABBY_MODE=sandbox in production',
        );
      }
      if (tabbyQaEmails(parsed.data.TABBY_QA_EMAILS).includes('*')) {
        throw new Error(
          '❌ Invalid environment variables:\nTABBY_QA_EMAILS="*" is not allowed in production',
        );
      }
    }
  }

  if (parsed.data.LIVE_CLASSROOM_ENABLED === 'true') {
    const ids = parsed.data.LIVE_CLASSROOM_TEST_USER_IDS.split(',').map((id) => id.trim()).filter(Boolean);
    if ((parsed.data.LIVE_CLASSROOM_ACCESS_MODE === 'allowlist' && ids.length === 0) || ids.some((id) => !z.uuid().safeParse(id).success)) {
      throw new Error('LIVE_CLASSROOM_TEST_USER_IDS must explicitly list private-test user UUIDs');
    }
    for (const key of ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'] as const) {
      if (!parsed.data[key]?.trim()) throw new Error(`${key} is required when LIVE_CLASSROOM_ENABLED=true`);
    }
    livekitEndpoint(parsed.data.LIVEKIT_URL, config.NODE_ENV as string | undefined);
    if (config.SCHEDULER_ENABLED === 'false') throw new Error('Live classroom requires SCHEDULER_ENABLED=true');
  }

  assertTabbyModeMatchesKeys(parsed.data);

  const previewViolations = guidancePreviewViolations(parsed.data);
  if (previewViolations.length > 0) {
    throw new Error(
      `❌ Invalid environment variables (guidance preview isolation):\n${previewViolations.join('\n')}`,
    );
  }

  if (parsed.data.NETWORK_LIVE_ENABLED === 'true' && !parsed.data.NETWORK_LIVE_AGENT_TOKEN)
    throw new Error('NETWORK_LIVE_AGENT_TOKEN is required when NETWORK_LIVE_ENABLED=true');
  if (parsed.data.NETWORK_LIVE_ENABLED === 'true' && parsed.data.NETWORK_LIVE_SSH_HOST) {
    if (!parsed.data.NETWORK_LIVE_SSH_USER || !parsed.data.NETWORK_LIVE_SSH_PRIVATE_KEY_B64 || !parsed.data.NETWORK_LIVE_SSH_HOST_KEY)
      throw new Error('NETWORK_LIVE_SSH_USER, NETWORK_LIVE_SSH_PRIVATE_KEY_B64 and NETWORK_LIVE_SSH_HOST_KEY are required for SSH transport');
  }
  return parsed.data;
}

/** قائمة بريد فحص تابي — مُصغَّرة بلا فراغات. */
export function tabbyQaEmails(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * الوضع يطابق المفاتيح في كل بيئة: `sk_test_` في وضع «حيّ» يعني دفعات
 * لا تُحصَّل أبداً، و`sk_live_` في وضع «تجريبي» يعني تجارب تُحصَّل فعلاً.
 */
function assertTabbyModeMatchesKeys(env: Env): void {
  if (!env.TABBY_ENABLED) return;
  const sandbox = env.TABBY_MODE === 'sandbox';
  for (const [key, prefix] of [
    ['TABBY_SECRET_KEY', 'sk_test_'],
    ['TABBY_PUBLIC_KEY', 'pk_test_'],
  ] as const) {
    const value = env[key];
    if (value && value.startsWith(prefix) !== sandbox) {
      throw new Error(
        `❌ Invalid environment variables:\nTABBY_MODE=${env.TABBY_MODE} does not match ${key} (test keys ⇔ sandbox)`,
      );
    }
  }
}
