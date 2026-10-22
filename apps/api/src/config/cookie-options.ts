/**
 * خيارات كوكي التجديد (`etra_rt`) — مصدر واحد قابل للاختبار.
 *
 * الخصائص المقصودة، وكلّ منها محروس بـ`cookie-options.spec.ts`:
 * - `httpOnly`: السكربت لا يقرؤها، فثغرة XSS لا تسرق رمز التجديد.
 * - `secure` في الإنتاج دائماً (وكلما كانت `SameSite=None`).
 * - `SameSite=Lax` افتراضياً: الواجهة والـAPI من أصل واحد، و`Lax` يحمي من CSRF
 *   ويسمح بعودة OAuth (تنقّل علوي بـGET).
 * - **بلا `Domain`**: كوكي host-only لا تُرسل إلى نطاقات فرعية (`*.etra.sa`).
 * - `Path=/api/auth`: لا تُرسل مع باقي مسارات الـAPI ولا مع الصفحات.
 *
 * لماذا بلا بادئة `__Host-`/`__Secure-`؟ `__Host-` تشترط `Path=/` وهذا يوسّع
 * نطاق إرسالها، وأي تغيير في الاسم يُسقط كل الجلسات القائمة ويترك الكوكي
 * القديمة بلا ماسح. الحماية نفسها حاصلة بخصائص أعلاه.
 */

export type CookieSameSite = 'lax' | 'strict' | 'none';

/**
 * قيمة خارج المجموعة (خطأ إملائي، أو حالة أحرف مختلفة) تُعامل `lax` الآمنة.
 * كانت القيمة تُمرَّر كما هي: `None` بحرف كبير كانت تُرسل `SameSite=None` بلا
 * `Secure` في بيئة غير الإنتاج لأن المقارنة النصّية تفشل، وقيمة غير معروفة
 * تُكتب في الترويسة كما هي.
 */
export function resolveSameSite(raw: string | undefined): CookieSameSite {
  const value = raw?.trim().toLowerCase();
  return value === 'none' || value === 'strict' || value === 'lax'
    ? value
    : 'lax';
}

export type AuthCookieOptions = {
  readonly httpOnly: true;
  readonly secure: boolean;
  readonly sameSite: CookieSameSite;
  readonly path: '/api/auth';
  readonly maxAge?: number;
};

export function authCookieOptions(
  env: NodeJS.ProcessEnv,
  maxAge?: number,
): AuthCookieOptions {
  const sameSite = resolveSameSite(env.COOKIE_SAMESITE);
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production' || sameSite === 'none',
    sameSite,
    path: '/api/auth',
    ...(maxAge ? { maxAge } : {}),
  };
}
