/**
 * هل المسار طلبُ ملفٍّ ثابت لا صفحة؟
 *
 * ⚠️ سببُ عطلٍ حقيقي: ملتقط الواجهة كان يعيد قشرة HTML بـ200 لأي مسار
 * مفقود — ومنها `/favicon.ico` و`/apple-touch-icon.png` في نشرٍ لم يحملهما.
 * خزّنت Bunny وCloudflare تلك الاستجابة ثلاثين يوماً تحت اسم الأيقونة، بنوع
 * `text/html` وبسياسة CSP قديمة (`'unsafe-inline'` و`https:`)، فظلّت الأيقونة
 * معطوبة ورصدها OWASP ZAP كثغرات CSP بعد إصلاح السياسة بأسبوعين.
 *
 * الأصل المفقود يجب أن يعود 404 — والكاش لا يخزّن 404 طويلاً.
 *
 * القائمة امتدادات صريحة لا «أي نقطة»: مسارات الصفحات تحمل معرّفات بنقاط
 * (`/certificates/ETRA-2026.0042`، أسماء مستخدمين) ويجب أن تبلغ القشرة.
 */
const ASSET_EXTENSION =
  /\.(?:ico|png|jpe?g|gif|webp|avif|svg|bmp|js|mjs|map|css|json|webmanifest|txt|xml|pdf|woff2?|ttf|otf|eot|mp4|webm|mp3|wasm)$/i;

/**
 * مقطع يبدأ بنقطة (`/.git/HEAD`، `/.env`) — `express.static` يتجاهل هذه
 * الملفات، فكانت تبلغ الملتقط وتُردّ بـ200 وقشرة HTML يقرؤها كل ماسح «ملفاً
 * مكشوفاً». `.well-known` وحده مسار معياري لا يُحجب مسبقاً.
 */
const HIDDEN_SEGMENT = /\/\.(?!well-known\/)[^/]/;

export function isAssetPath(path: string): boolean {
  if (path.startsWith('/_next/')) return true;
  if (HIDDEN_SEGMENT.test(path)) return true;
  return ASSET_EXTENSION.test(path);
}
