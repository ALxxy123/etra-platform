import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * بناء ترويسات الأمن (CSP وأخواتها) في وحدة مستقلة قابلة للاختبار.
 *
 * `main.ts` لا يُختبر وحدوياً (يُقلع تطبيق Nest كاملاً)، وسياسة CSP خطأٌ فيها
 * يُعطّل الواجهة كلها بصمت — فالمنطق كلّه هنا مع specs تثبّت العقد.
 */

export type InlineHashes = {
  readonly scripts: readonly string[];
  readonly styles: readonly string[];
};

/** وسم `<script>` بلا `src` — أي سكربت داخلي يحتاج هاشاً في CSP. */
const INLINE_SCRIPT = /<script(?![^>]*\ssrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi;
const INLINE_STYLE = /<style[^>]*>([\s\S]*?)<\/style>/gi;

export function sourceHash(body: string): string {
  return `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`;
}

export function hashesFromHtml(html: string): InlineHashes {
  const collect = (pattern: RegExp): string[] => {
    const found = new Set<string>();
    for (const match of html.matchAll(pattern))
      found.add(sourceHash(match[1] ?? ''));
    return [...found];
  };
  return { scripts: collect(INLINE_SCRIPT), styles: collect(INLINE_STYLE) };
}

function htmlFilesIn(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...htmlFilesIn(full, base));
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

/**
 * يمسح كل صفحات البناء المُصدَّر ويجمع هاشات سكربتاتها الداخلية.
 *
 * يُحسب عند الإقلاع من الملفات نفسها — فيتجدّد تلقائياً مع كل بناء. أي قائمة
 * هاشات مكتوبة يدوياً كانت ستتعفّن مع أول تغيير في الواجهة وتُسقطها بصمت.
 */
export function collectInlineHashes(webDist: string): InlineHashes {
  const scripts = new Set<string>();
  const styles = new Set<string>();
  for (const file of htmlFilesIn(webDist)) {
    const found = hashesFromHtml(readFileSync(file, 'utf8'));
    for (const hash of found.scripts) scripts.add(hash);
    for (const hash of found.styles) styles.add(hash);
  }
  return { scripts: [...scripts], styles: [...styles] };
}

const ORIGIN_PROTOCOLS = new Set(['https:', 'wss:', 'http:', 'ws:']);

/** `https://files.etra.sa/x/y` ← `https://files.etra.sa`؛ وغير الصالح ← null. */
export function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!ORIGIN_PROTOCOLS.has(url.protocol)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** `https://etra.sa` ← `wss://etra.sa` (وكذلك http ← ws للتشغيل المحلي). */
export function toWebSocketOrigin(origin: string | null): string | null {
  if (!origin) return null;
  return origin.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
}

function splitHosts(value: string | undefined): string[] {
  return (value ?? '')
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function unique(values: (string | null)[]): string[] {
  return [
    ...new Set(values.filter((value): value is string => Boolean(value))),
  ];
}

/**
 * الأصول المسموح لها بطلبات cross-origin: أصل الواجهة + أي أصول إضافية.
 *
 * `WEB_ORIGIN` يبقى قيمة واحدة لأن عشر خدمات تبني منه روابط (بريد، شهادات،
 * إعادة توجيه بعد الدفع)؛ التوسعة تأتي من `EXTRA_CORS_ORIGINS` وحدها.
 */
export function parseWebOrigins(
  raw: string | undefined,
  extra?: string | undefined,
): string[] {
  return unique(
    [raw ?? 'http://localhost:3000', ...(extra ?? '').split(',')]
      .map((entry) => entry.trim())
      .filter(Boolean),
  );
}

/**
 * أصول واجهة S3 التي يرفع إليها **المتصفّح** مباشرةً برابط موقّع.
 *
 * الرفع لا يمرّ بالـAPI (انظر `R2Storage`)، فـ`connect-src 'self'` لا تغطّيه:
 * بدون هذه الأصول يحجب المتصفّح كل رفع صورة أو ملف بصمت — وهو ما كان يظهر
 * للأدمن كـ«تعذّر رفع الصورة» بلا سبب مفهوم.
 *
 * ويُدرج الشكلان: عنوان الحساب (path-style) والحاوية كنطاق فرعي
 * (virtual-hosted) — لأن SDK يختار الثاني، والأول يبقى للتوافق.
 */
export function r2UploadOrigins(env: NodeJS.ProcessEnv): string[] {
  const endpoint =
    originOf(env.R2_ENDPOINT) ??
    (env.R2_ACCOUNT_ID?.trim()
      ? `https://${env.R2_ACCOUNT_ID.trim()}.r2.cloudflarestorage.com`
      : null);
  if (!endpoint) return [];
  const bucket = (env.R2_BUCKET_NAME ?? env.R2_BUCKET ?? 'etra-files').trim();
  return unique([
    endpoint,
    bucket ? endpoint.replace('https://', `https://${bucket}.`) : null,
  ]);
}

/**
 * أصول حاوية المقاطع (CranL Storage) — المتصفّح يكلّمها مباشرةً.
 *
 * المرشد يرفع الأجزاء إليها (`connect-src`)، والمشغّل يجلب منها أجزاء HLS
 * (`connect-src` لأن hls.js يجلبها بـXHR) والملف المباشر في وضع `direct`
 * (`media-src`) والصورة المصغّرة (`img-src`). كلها روابط موقّعة على واجهة S3
 * نفسها، فالأصل واحد: عنوان `VIDEO_S3_ENDPOINT` بشكليه.
 */
export function videoStorageOrigins(env: NodeJS.ProcessEnv): string[] {
  const endpoint = originOf(env.VIDEO_S3_ENDPOINT);
  if (!endpoint) return [];
  const bucket = env.VIDEO_S3_BUCKET?.trim();
  return unique([
    endpoint,
    bucket ? endpoint.replace('https://', `https://${bucket}.`) : null,
  ]);
}

export type CspHosts = {
  readonly img: string[];
  readonly connect: string[];
  readonly frame: string[];
};

/**
 * قوائم النطاقات المسموح بها — تُشتقّ من إعدادات المشروع نفسها لا من قائمة
 * مكتوبة على البركة، مع متغيّرات `CSP_*_HOSTS` كمنفذ توسيع من لوحة النشر بلا
 * إعادة نشر (نطاق صور جديد في محتوى قائم مثلاً).
 */
export function resolveCspHosts(env: NodeJS.ProcessEnv): CspHosts {
  const webOrigins = parseWebOrigins(
    env.WEB_ORIGIN,
    env.EXTRA_CORS_ORIGINS,
  ).map((origin) => originOf(origin));

  // روابط الرفع الموقّعة تتجه إلى واجهة S3 نفسها، لا إلى نطاق العرض العام.
  const r2Endpoint =
    originOf(env.R2_ENDPOINT) ??
    originOf(
      env.R2_ACCOUNT_ID
        ? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
        : undefined,
    );

  const img = unique([
    'https://files.etra.sa',
    'https://cdn.etra.sa',
    originOf(env.R2_PUBLIC_URL),
    originOf(env.R2_PUBLIC_BASE_URL),
    // صورة حساب Discord المربوط في صفحة الملف الشخصي.
    'https://cdn.discordapp.com',
    /*
     * صورة حساب قوقل (`picture` في رمز الدخول) تُحفظ رابطاً كما هي.
     *
     * مثبَّتة لا عبر `CSP_IMG_HOSTS`: كانت معلَّقة بالمتغيّر وحده، فلمّا غاب
     * من بيئة الإنتاج اختفت صور كل من دخل بقوقل (1.56.1). والحسابات القديمة
     * تحمل روابط lh4–lh6 بالصيغة السابقة.
     */
    'https://lh3.googleusercontent.com',
    'https://lh4.googleusercontent.com',
    'https://lh5.googleusercontent.com',
    'https://lh6.googleusercontent.com',
    ...splitHosts(env.CSP_IMG_HOSTS),
    // الصورة المصغّرة والملف المباشر لمقاطع CranL (`media-src` يرث هذه القائمة).
    ...videoStorageOrigins(env),
    /*
     * وسائط المحادثة الخاصة: صور ومقاطع تُقرأ بروابط موقّعة على واجهة S3
     * لا على النطاق العام. آمن في `img-src`: كل طلب على هذا الأصل بلا توقيع
     * صالح يُرفض، فلا يفتح مصدر محتوى لأحد.
     */
    ...r2UploadOrigins(env),
  ]);

  const posthog =
    originOf(env.NEXT_PUBLIC_POSTHOG_HOST) ?? 'https://eu.i.posthog.com';
  const connect = unique([
    posthog,
    // وجهة Beacon الخاصة بـCloudflare Web Analytics.
    'https://cloudflareinsights.com',
    // وجهة PUT للرفع المباشر إلى R2 عبر الرابط الموقّع.
    r2Endpoint,
    // Read inert HTML attachments for their sandboxed lesson preview.
    'https://files.etra.sa',
    originOf(env.R2_PUBLIC_URL),
    originOf(env.R2_PUBLIC_BASE_URL),
    // posthog-js يجلب إعداداته من نطاق الأصول المرافق (eu-assets/us-assets).
    posthog.replace(/:\/\/([a-z]+)\.i\./, '://$1-assets.i.'),
    originOf(env.NEXT_PUBLIC_SENTRY_DSN),
    originOf(env.SENTRY_DSN),
    originOf(env.NEXT_PUBLIC_WS_URL),
    // socket.io على نفس الأصل يترقّى إلى wss — و`'self'` وحدها لا تغطّيه
    // في كل المتصفّحات، فيُدرج الأصل صراحةً.
    ...webOrigins.map(toWebSocketOrigin),
    ...webOrigins,
    ...r2UploadOrigins(env),
    /*
     * وجهة رفع TUS لمقاطع الدروس.
     *
     * الملف يذهب من متصفّح المرشد إلى Bunny مباشرة (لا يمرّ بخادمنا)، فهو
     * نداء `connect-src` لا `frame-src`. ونقصه لا يُظهر رسالة للمرشد: يفشل
     * الرفع صامتاً بخطأ في وحدة التحكّم لا يراه ولا يملك تفسيره.
     *
     * مثبَّت لا مشتقّ من متغيّر بيئة: نطاق الرفع ثابتٌ في Bunny Stream،
     * والاعتماد على متغيّر يعني رفعاً معطَّلاً في كل نشرٍ يُنسى فيه.
     */
    'https://video.bunnycdn.com',
    // أجزاء رفع CranL وأجزاء HLS الموقّعة (انظر `videoStorageOrigins`).
    ...videoStorageOrigins(env),
    ...splitHosts(env.CSP_CONNECT_HOSTS),
    ...(env.LIVE_CLASSROOM_ENABLED === 'true' ? [
      originOf(env.LIVEKIT_URL),
      originOf(env.LIVEKIT_URL?.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:')),
    ] : []),
  ]);

  /*
   * ⚠️ ملاحة الإطار تمرّ بثلاثة نطاقات لا واحد، و**CSP يفحص كل قفزة إعادة
   * توجيه** لا الوجهة الأولى وحدها. فنقص أيّ حلقة يحجب الإطار كلّه ويعرض
   * رسالة المتصفّح «هذا المحتوى محظور» مكان نموذج البطاقة.
   *
   * السلسلة كما رُصدت حيّاً (2026-09-03) على رابط دفع حقيقي:
   *   https://streampay.sa/s/<id>
   *     → 301 https://stream-app-service.streampay.sa/api/v1/short-url/<id>
   *     → 307 https://billing.streampay.sa/payment-link/<uuid>?organization_id=…
   *
   * `paymentUrl` يأتي من البوابة كما هو (`streampay.provider.ts::createPayment`)
   * فلا نتحكّم في شكله؛ والنطاقات مثبَّتة هنا لا في متغيّر بيئة وحده لأن
   * الاعتماد على `CSP_FRAME_HOSTS` هو ما أوقف المبيعات: كانت قيمته
   * `https://streampay.sa` وحدها — القفزة الأولى فقط.
   */
  const frame = unique([
    // Fixed Sandpack runtime used by explicit, opt-in code previews; no wildcard.
    'https://2-19-8-sandpack.codesandbox.io',
    'https://embed.figma.com',
    'https://www.figma.com',
    // Actual student certificates can be served by a separate configured API.
    originOf(env.API_PUBLIC_URL),
    originOf(env.NEXT_PUBLIC_API_URL),
    // نطاق سكربت الـSDK…
    'https://stream-embed.streampay.sa',
    // …والقفزة الأولى: SDK يضع `src` = رابط الدفع كما ردّته البوابة.
    'https://streampay.sa',
    // …ثم مختصِر الروابط الذي يعيد التوجيه…
    'https://stream-app-service.streampay.sa',
    // …ثم صفحة الدفع الفعلية التي تحمل نموذج البطاقة.
    'https://billing.streampay.sa',
    'https://iframe.mediadelivery.net',
    /*
     * ⚠️ النطاقان معاً لا أحدهما: إطار الدرس يُركَّب على النطاق المحسّن
     * للخصوصية (`youtube-nocookie`) بينما تُحمّل الواجهة البرمجية من
     * `www.youtube.com`، وYouTube قد ترتدّ بينهما. نقصُ أيّهما يحجب الدرس
     * ويُظهر مستطيلاً أسود بلا رسالة.
     */
    'https://www.youtube.com',
    'https://www.youtube-nocookie.com',
    // تابي لا إطار لها هنا: نوافذ ودجاتها داخل الصفحة (انظر `TABBY_WIDGETS`)،
    // والتحويل إلى صفحة الدفع تنقّلٌ كامل لا يمرّ بـCSP.
    ...splitHosts(env.CSP_FRAME_HOSTS),
  ]);

  return { img, connect, frame };
}

export type Directives = Record<string, string[]>;

/**
 * أصول تُضمَّن **خارج** الموقع عمداً — شعار البريد تحديداً.
 *
 * helmet يضع `Cross-Origin-Resource-Policy: same-origin` على كل استجابة،
 * فيرفض المتصفّح عرض الشعار في أي سياق من أصل آخر: عملاء البريد التي تجلب
 * الصور مباشرة (لا عبر وسيط مثل Gmail)، وإطار معاينة البريد المعزول في
 * استوديو الإعلانات. الاستثناء بالاسم لا بالنمط: بقية الأصول تبقى محصورة.
 */
// `live.png` (/og/live.png): the live-link share card, which chat apps may load in place.
const CROSS_ORIGIN_ASSETS = new Set(['logo-email.png', 'etra-logo.png', 'seat-gift-etra.jpg', 'live.png']);

export function isCrossOriginAsset(fileName: string): boolean {
  return CROSS_ORIGIN_ASSETS.has(fileName);
}

/**
 * السياسة الأساسية: تسري على استجابات `/api` وعلى كل ما ليس HTML.
 * لا سكربتات داخلية هنا إطلاقاً — استجابة JSON لا تحتاج أياً منها.
 */
export function buildBaseDirectives(
  env: NodeJS.ProcessEnv,
  hosts: CspHosts = resolveCspHosts(env),
): Directives {
  return {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'script-src-attr': ["'none'"],
    'style-src': ["'self'"],
    'img-src': ["'self'", 'data:', 'blob:', ...hosts.img],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", ...hosts.connect],
    'media-src': ["'self'", 'blob:', ...hosts.img],
    'frame-src': ["'self'", 'blob:', ...hosts.frame],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
    'upgrade-insecure-requests': [],
  };
}

/**
 * ودجات تابي الرسمية (`TabbyPromo`/`TabbyCard`) — أقلّ ما تعمل به، مقيساً في
 * Chromium بالسكربتات الحقيقية مع فتح نافذتَي «لمعرفة المزيد» و«عرض الخيارات»
 * (2026-09-24): صفر مخالفات بهذه الإضافات، وأي حذف منها يكسر شيئاً.
 *
 * - `script-src`: السكربتان من `checkout.tabby.ai` وحده.
 * - `connect-src`: الودجت يجلب خطط التقسيط (`/widgets/api/web`) ويرسل قياساته
 *   إلى الأصل نفسه.
 * - `img-src`: شعارات النوافذ من الأصل نفسه.
 * - `font-src`: خطّ تابي من `cdn.tabby.ai`.
 * - `style-src-elem 'unsafe-inline'`: انظر `buildHtmlDirectives`.
 *
 * لا `frame-src`: النوافذ طبقات داخل الصفحة لا إطارات.
 */
export const TABBY_WIDGETS = {
  script: 'https://checkout.tabby.ai',
  connect: 'https://checkout.tabby.ai',
  img: 'https://checkout.tabby.ai',
  font: 'https://cdn.tabby.ai',
} as const;

/**
 * `Referrer-Policy` — `strict-origin` بدل افتراضي helmet (`no-referrer`).
 *
 * واجهة ودجات تابي (`checkout.tabby.ai/widgets/api/web`) **ترفض بـ٤٠٠ كل طلب بلا
 * `Referer`**، فيعرض الودجت أرقاماً عامّة لا خطط التاجر (١٠٠ ﷼ ⇒ «٨٫٣٣/شهر»
 * بدل ٤ × ٢٥٫٢٩) — قيس في Chromium (2026-09-25): `no-referrer` و`same-origin`
 * ⇒ ٤٠٠، و`strict-origin` ⇒ ٢٠٠. وطلبات السكربت تأخذ سياسة الوثيقة، فلا تكفي
 * سمةٌ على وسم السكربت.
 *
 * `strict-origin` أضيق ما يعمل: الطرف الثالث يرى الأصل وحده (`https://etra.sa/`)
 * — لا المسار ولا الاستعلام، فرموز إعادة التعيين ومعاملات صفحة نتيجة الدفع لا
 * تتسرّب — ولا شيء إطلاقاً عند النزول من HTTPS إلى HTTP.
 */
export const REFERRER_POLICY = 'strict-origin' as const;

/**
 * سياسة صفحات HTML: الأساسية + هاشات سكربتات Next الداخلية + ودجات تابي.
 *
 * ⚠️ `style-src-elem 'self' 'unsafe-inline'` — الاستثناء الوحيد في الأنماط،
 * ولسبب واحد: ودجات تابي الرسمية (شرطٌ في فحص تابي) تحقن عناصر `<style>` في
 * Shadow DOM الخاص بها وقت التشغيل. قيس بسياسة إترا الصارمة: ٤٤١ عنصر نمط
 * محجوب وبطاقة عرضها 1530px بلا تنسيق. والبدائل مسدودة:
 * - الهاشات: محتوى الأنماط يتغيّر مع كل إصدار من سكربت غير مُرقَّم، ووجود
 *   هاش في التوجيه نفسه **يُبطل** `'unsafe-inline'` (CSP3) — لذا لا هاشات في
 *   `style-src-elem`.
 * - nonce: السكربت يُنشئ عناصره بنفسه ولا يمرّر nonce.
 * - عزل الودجت في إطار: نافذة «لمعرفة المزيد» طبقة فوق الصفحة فتُقصّ داخله.
 * - سياسة لكل مسار: الواجهة تطبيق صفحة واحدة، فالسياسة واحدة لكل المسارات.
 *
 * ما يبقى محكماً: `script-src` بلا `'unsafe-inline'` ولا `'unsafe-eval'` (فحقن
 * `<style>` يتطلّب ثغرة HTML أصلاً ولا ينفّذ شيفرة)، و`style-src` نفسها تبقى
 * `'self'` + هاشات للمتصفّحات التي لا تعرف `style-src-elem`، وتسريب البيانات
 * بـCSS محصور في قوائم `img-src`/`font-src`/`connect-src` المغلقة.
 *
 * ⚠️ `style-src-attr 'unsafe-inline'` مقصود وموثَّق: الواجهة تستخدم خاصية
 * `style` في مئات المواضع (و`recharts` يولّدها ديناميكياً على عناصر SVG)،
 * والهاشات لا تنطبق عملياً على خواص متغيّرة. الفارق أن `style-src` نفسها تبقى
 * `'self'` + هاشات ⇒ لا يمكن حقن عنصر `<style>` كامل، وهو مسار الاستغلال
 * الفعلي. أما `script-src` فبلا `'unsafe-inline'` ولا `'unsafe-eval'`.
 */
export function buildHtmlDirectives(
  env: NodeJS.ProcessEnv,
  hashes: InlineHashes,
  hosts: CspHosts = resolveCspHosts(env),
): Directives {
  const base = buildBaseDirectives(env, hosts);
  return {
    ...base,
    'script-src': [
      "'self'",
      'https://stream-embed.streampay.sa',
      // Cloudflare يحقن Web Analytics في HTML عند تفعيله على النطاق.
      'https://static.cloudflareinsights.com',
      /*
       * YouTube IFrame Player API — به يقود مشغّل إترا درسَ الفيديو.
       *
       * ليست زينة: بدونه لا سبيل إلى `controls=0`، فيعود إطار YouTube بشريطه
       * وزرّ «Watch on YouTube» فوق درسٍ مدفوع. والسكربت لا ينشر إلا على
       * `www.youtube.com` حتى حين يكون الإطار على النطاق المحسّن للخصوصية.
       */
      'https://www.youtube.com',
      TABBY_WIDGETS.script,
      ...hashes.scripts,
    ],
    'style-src': ["'self'", ...hashes.styles],
    'style-src-elem': ["'self'", "'unsafe-inline'"],
    'style-src-attr': ["'unsafe-inline'"],
    'img-src': [...(base['img-src'] ?? []), TABBY_WIDGETS.img],
    'font-src': [...(base['font-src'] ?? []), TABBY_WIDGETS.font],
    'connect-src': [...(base['connect-src'] ?? []), TABBY_WIDGETS.connect],
  };
}

export function serializeCsp(directives: Directives): string {
  return Object.entries(directives)
    .map(([name, values]) =>
      values.length ? `${name} ${values.join(' ')}` : name,
    )
    .join('; ');
}

/**
 * إترا لا تستخدم أياً من هذه الواجهات — عدا الدفع.
 *
 * ⚠️ `payment=(self)` وحدها **لا تكفي**: الأصل المُدرَج هو من يملك الإذن،
 * و`self` هنا هي إترا لا البوابة. ونموذج البطاقة يعيش في إطار **مغاير
 * الأصل** (`billing.streampay.sa`)، فبقيت Payment Request API — أي Apple Pay
 * وGoogle Pay — محجوبة داخله. الـSDK يضع `allow="payment *"` على الإطار،
 * لكن التفويض لا يتجاوز سقف سياسة الوثيقة الأمّ؛ فالأصل يُدرَج صراحةً.
 */
/**
 * أصول إطارات الفيديو — مشغّل Bunny ومشغّل YouTube.
 *
 * ⚠️ سببُ عطلٍ حقيقي: `fullscreen=(self)` وحدها كانت تمنع إطار YouTube من
 * ملء الشاشة، **فيستبدل YouTube زرَّ ملء الشاشة بزرّ «Watch on YouTube»** —
 * أي أن سياسةً عندنا هي ما كان يدفع الطالب خارج إترا ويسلّمه رابط الدرس.
 *
 * وكذلك `autoplay`: أمر التشغيل يأتي من نقرة الطالب في صفحتنا لا داخل الإطار،
 * فبلا تفويض يعدّه المتصفّح تشغيلاً تلقائياً ويرفضه — ويبقى الدرس ساكناً.
 */
const VIDEO_FRAME_ORIGINS = [
  'https://iframe.mediadelivery.net',
  'https://www.youtube-nocookie.com',
  'https://www.youtube.com',
];

const delegated = (feature: string): string =>
  `${feature}=(self ${VIDEO_FRAME_ORIGINS.map((origin) => `"${origin}"`).join(' ')})`;

export const PERMISSIONS_POLICY = [
  'accelerometer=()',
  delegated('autoplay'),
  'camera=()',
  'display-capture=()',
  delegated('encrypted-media'),
  delegated('fullscreen'),
  'geolocation=()',
  'gyroscope=()',
  'magnetometer=()',
  'microphone=()',
  'payment=(self "https://billing.streampay.sa")',
  'usb=()',
].join(', ');

/** SPA navigation shares one document policy; only same-origin capture is delegated. */
export function permissionsPolicy(env: NodeJS.ProcessEnv): string {
  return env.LIVE_CLASSROOM_ENABLED === 'true'
    ? PERMISSIONS_POLICY.replace('camera=()', 'camera=(self)')
      .replace('microphone=()', 'microphone=(self)')
      .replace('display-capture=()', 'display-capture=(self)')
    : PERMISSIONS_POLICY;
}

/**
 * HSTS صريحة — لا نترك القرار لافتراضيات helmet.
 *
 * ⚠️ كان الأصل يرسل `max-age=31536000; includeSubDomains` (افتراضي helmet)،
 * بينما يستبدلها Cloudflare على الحافة بـ`max-age=15552000` وحدها. فالسياسة
 * الفعلية للمتصفّح بلا `includeSubDomains` **بإعداد خارج الكود**، وإزالة ذلك
 * الإعداد يوماً كانت ستُفعّل `includeSubDomains` على كل `*.etra.sa` فجأةً ــ
 * أي نطاق فرعي (بريد، لوحات، خدمات طرف ثالث) لا يخدم HTTPS صالحاً يصير
 * غير قابل للوصول عند كل زائر سبق له زيارة الموقع، طوال مدّة `max-age`، ولا
 * يُلغى إلا بانتهائها.
 *
 * فالقيمة الافتراضية هنا مطابقة لما يراه المتصفّح اليوم (بلا `includeSubDomains`)،
 * والتشديد قرار صريح بمتغيّر بيئة بعد التحقق من كل النطاقات الفرعية:
 * - `HSTS_INCLUDE_SUBDOMAINS=true`
 * - `HSTS_PRELOAD=true` — **لا يُرسل إلا** مع `includeSubDomains` و`max-age` ≥
 *   سنة (شرط قوائم المتصفّحات)، وهو التزام شبه نهائي: الخروج من القائمة يستغرق
 *   شهوراً. لا تفعّله إلا بعد التقديم المقصود في hstspreload.org.
 */
export const HSTS_DEFAULT_MAX_AGE = 31_536_000;
const HSTS_MAX_AGE_CEILING = 63_072_000;
const HSTS_PRELOAD_MIN_MAX_AGE = 31_536_000;

export type HstsOptions = {
  readonly maxAge: number;
  readonly includeSubDomains: boolean;
  readonly preload: boolean;
};

export function resolveHsts(env: NodeJS.ProcessEnv): HstsOptions {
  const requested = Number.parseInt(env.HSTS_MAX_AGE ?? '', 10);
  const maxAge =
    Number.isFinite(requested) &&
    requested >= 0 &&
    requested <= HSTS_MAX_AGE_CEILING
      ? requested
      : HSTS_DEFAULT_MAX_AGE;
  const includeSubDomains = env.HSTS_INCLUDE_SUBDOMAINS?.trim() === 'true';
  const preload =
    env.HSTS_PRELOAD?.trim() === 'true' &&
    includeSubDomains &&
    maxAge >= HSTS_PRELOAD_MIN_MAX_AGE;
  return { maxAge, includeSubDomains, preload };
}

export const CACHE_IMMUTABLE = 'public, max-age=31536000, immutable';
export const CACHE_NO_STORE = 'no-store';
export const CACHE_REVALIDATE = 'no-cache';
export const CACHE_PUBLIC_HOUR = 'public, max-age=3600';
/**
 * صور وخطوط `public/` غير المبصومة (صور المرشدين، الرسوم): يومٌ طازج ثم
 * أسبوعٌ يُقدَّم فيه المخزَّن فوراً بينما يُجلب الجديد في الخلفية. لا `immutable`:
 * الاسم قد يُعاد استخدامه لصورة جديدة، فاليوم سقف ما يبقى قديماً.
 */
export const CACHE_STATIC_MEDIA =
  'public, max-age=86400, stale-while-revalidate=604800';

/** امتدادات الوسائط الثابتة التي تستحق `CACHE_STATIC_MEDIA`. */
export function isStaticMedia(name: string): boolean {
  return /.(png|jpe?g|webp|avif|gif|svg|ico|woff2?|ttf|otf)$/i.test(name);
}
