/**
 * قيمة `trust proxy` في Express من `TRUST_PROXY`.
 *
 * ⚠️ لماذا يهمّ: `ThrottlerGuard` يحدّ المعدّل بـ`req.ip`. وخلف Cloudflare ثم
 * Bunny ثم مدخل CranL يكون `req.ip` بلا هذا الإعداد **عنوان آخر وسيط** — فكل
 * الزوّار يتقاسمون عدّاداً واحداً: عشر محاولات دخول في الدقيقة للمنصّة كلها،
 * ومهاجمٌ واحد يستنفدها على الجميع.
 *
 * والعكس أخطر: `true` يصدّق كل قفزة في `X-Forwarded-For`، والقفزة الأولى
 * يكتبها العميل نفسه — فيختار عنوانه ويتجاوز كل حدّ. لذلك لا تُقبل `true`:
 * عدد القفزات الموثوقة بالضبط، أو قائمة شبكات الوسطاء.
 *
 * الافتراضي `false` (سلوك ما قبل الإعداد). يُضبط بعد التحقق من السلسلة
 * الفعلية — انظر `docs/operations/deploy.md`.
 */
export type TrustProxySetting = false | number | string[];

const MAX_HOPS = 10;

export function parseTrustProxy(raw: string | undefined): TrustProxySetting {
  const value = raw?.trim() ?? '';
  if (value === '' || value === 'false' || value === '0') return false;
  if (value === 'true') {
    throw new Error(
      'TRUST_PROXY=true مرفوض: يصدّق عنواناً يكتبه العميل. اضبط عدد القفزات أو قائمة الشبكات.',
    );
  }
  if (/^-?\d+(\.\d+)?$/.test(value)) {
    const hops = Number(value);
    if (!Number.isInteger(hops) || hops < 1 || hops > MAX_HOPS) {
      throw new Error(`TRUST_PROXY يجب أن يكون عدداً صحيحاً بين 1 و${MAX_HOPS}`);
    }
    return hops;
  }
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}
