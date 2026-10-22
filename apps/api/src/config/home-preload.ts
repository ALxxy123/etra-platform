/**
 * تلميح تحميل مسبق لغلاف الهيرو في الصفحة الرئيسية.
 *
 * ## المشكلة (مقيسة)
 * عنصر LCP في `/` هو غلاف معسكر داخل `HeroShowcase`. وعنوانه لا يُعرف إلا بعد
 * سلسلة: HTML ← JavaScript ← `GET /api/courses/bootcamps` ← رسم البطاقات ← طلب
 * الصورة. فتبدأ الصورة متأخرة ~١٫٤ث (`resourceLoadDelay`) والواجهة نفسها تنتظر.
 *
 * ## الحلّ
 * الخادم يعرف القائمة، فيحقن في `<head>` وسم `preload` للغلافين الأماميين لتبدأ
 * الصورة مع HTML لا بعد JavaScript. في Lighthouse سطح المكتب (٥ تشغيلات،
 * البناء نفسه): الدرجة ٨٩ ← ٩٦ وLCP ‏٢٫١٨ ← ١٫٣٩ث.
 *
 * ## الضمانات
 * - بيانات عامة فقط (المعسكرات المنشورة)؛ لا شيء يخصّ مستخدماً.
 * - لا يُحقن إلا رابط يقع في قائمة `img-src` المسموحة في CSP أو مسار من الأصل
 *   نفسه — فلا يُنتج الوسم طلباً يحجبه المتصفح، ولا يقبل قيمة أدخلها أدمن
 *   تشير إلى نطاق غريب.
 * - فشل الاستعلام أو بطؤه لا يؤخّر الصفحة: الصفحة تُرسل بلا وسوم.
 * - اختيار الغلافين يطابق `showcaseBootcamps` في الواجهة (يحرسه اختبار في
 *   `homeCopy.spec.ts`)؛ وأي انحراف يهدر وسماً فقط ولا يكسر شيئاً.
 */

export type HeroSource = {
  readonly enrollmentOpen: boolean;
  readonly course: { readonly thumbnailUrl: string | null };
};

/** عدد بطاقات الهيرو (يطابق `showcaseBootcamps(rows, 3)`). */
const SHOWCASE_SIZE = 3;
/** البطاقتان اللتان تُحمَّلان فوراً في الواجهة (`HeroShowcase`: index < 2). */
const EAGER_CARDS = 2;

function uploadedCover(row: HeroSource): string | null {
  const value = row.course.thumbnailUrl?.trim();
  return value ? value : null;
}

/**
 * غلاف كل بطاقة هيرو بترتيبها (null = لا غلاف مرفوع، أي احتياط منسَّق ثابت).
 * الفرز مطابق لـ`showcaseBootcamps`: المفتوح للتسجيل أولاً، ثم صاحب الغلاف
 * المرفوع، ثم ترتيب الخادم.
 */
export function heroCovers(rows: readonly HeroSource[]): (string | null)[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort(
      (a, b) =>
        Number(b.row.enrollmentOpen) - Number(a.row.enrollmentOpen) ||
        Number(uploadedCover(b.row) !== null) -
          Number(uploadedCover(a.row) !== null) ||
        a.index - b.index,
    )
    .slice(0, SHOWCASE_SIZE)
    .map(({ row }) => uploadedCover(row));
}

/** رابط صالح للتحميل المسبق: من الأصول المسموحة، أو مسار من الأصل نفسه. */
export function safePreloadHref(
  value: string,
  allowedOrigins: readonly string[],
): string | null {
  // حرف تحكّم (ومنه CR/LF) لا يدخل وسماً؛ المسافة مسموحة وتُرمَّز لاحقاً.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  if (value.startsWith('/') && !value.startsWith('//')) {
    return encodeURI(decodeSafe(value));
  }
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || !allowedOrigins.includes(url.origin)) {
    return null;
  }
  return url.href;
}

function decodeSafe(value: string): string {
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * وسوم `<link rel="preload" as="image">` للبطاقتين الأماميتين. الأولى بأولوية
 * عالية (كما `fetchPriority="high"` في `HeroShowcase`).
 */
export function heroPreloadTags(
  covers: readonly (string | null)[],
  allowedOrigins: readonly string[],
): string {
  const tags: string[] = [];
  covers.slice(0, EAGER_CARDS).forEach((cover, index) => {
    if (!cover) return;
    const href = safePreloadHref(cover, allowedOrigins);
    if (!href) return;
    tags.push(
      `<link rel="preload" as="image" href="${escapeAttr(href)}"${
        index === 0 ? ' fetchpriority="high"' : ''
      }>`,
    );
  });
  return tags.join('');
}

/** يحقن الوسوم أول `<head>`؛ بلا وسوم أو بلا `<head>` يعيد HTML كما هو. */
export function injectIntoHead(html: string, tags: string): string {
  if (!tags) return html;
  const at = html.indexOf('<head>');
  if (at === -1) return html;
  const end = at + '<head>'.length;
  return `${html.slice(0, end)}${tags}${html.slice(end)}`;
}

/**
 * مزوّد الوسوم بذاكرة قصيرة. يشارك الاستعلامَ المتزامنين، ويُبقي آخر نتيجة
 * سليمة إن فشل التحديث، ولا يرمي أبداً (الصفحة لا تنتظر ولا تسقط بسببه).
 */
export function createHeroPreloadProvider(options: {
  load: () => Promise<readonly HeroSource[]>;
  allowedOrigins: readonly string[];
  ttlMs?: number;
  timeoutMs?: number;
  now?: () => number;
}): () => Promise<string> {
  const ttlMs = options.ttlMs ?? 60_000;
  const timeoutMs = options.timeoutMs ?? 400;
  const now = options.now ?? Date.now;
  let tags = '';
  let freshUntil = 0;
  let attempted = false;
  let inflight: Promise<void> | null = null;

  const refresh = (): Promise<void> => {
    inflight ??= options
      .load()
      .then((rows) => {
        tags = heroPreloadTags(heroCovers(rows), options.allowedOrigins);
        freshUntil = now() + ttlMs;
      })
      .catch(() => {
        // نُبقي ما لدينا ونعيد المحاولة بعد مهلة قصيرة لا عند كل طلب.
        freshUntil = now() + Math.min(ttlMs, 10_000);
      })
      .finally(() => {
        attempted = true;
        inflight = null;
      });
    return inflight;
  };

  return async () => {
    if (now() < freshUntil) return tags;
    const pending = refresh();
    // بعد أول محاولة يُخدَم المخزَّن فوراً والتحديث يجري في الخلفية؛ وأول طلب
    // بعد الإقلاع وحده ينتظر، بحدّ أقصى، كي لا تخرج الصفحة الأولى بلا وسوم.
    if (attempted) return tags;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      pending,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
    clearTimeout(timer);
    return tags;
  };
}
