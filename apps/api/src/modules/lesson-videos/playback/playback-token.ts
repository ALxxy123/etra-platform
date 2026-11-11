import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * رمز جلسة مشاهدة — يحمله رابط قائمة HLS نفسه.
 *
 * Safari يشغّل HLS بمشغّله المدمج ولا يرسل ترويسة `Authorization` مع طلبات
 * القوائم، فالتفويض يسكن الرابط: `<payload>.<hmac>`. الحمولة تقول **أيّ مقطع**
 * و**لمن** و**حتى متى** و**لأيّ غرض**؛ ولا شيء فيها سرّي — السرّ في التوقيع.
 *
 * الصلاحية تُفحص كاملةً عند إصدار الرمز (`ensureCanAccessLesson`)، والرمز
 * يُبقيها حيّة لمهلته فقط. سحب الاشتراك أثناء جلسة مفتوحة يسري عند انتهائها.
 */
/**
 * `preview`: زائر بلا حساب يشاهد درس معاينة مجانية. لا مستخدم خلفه، فحقل
 * `s` فيه ثابتٌ (`guest`) والصلاحية تُشتقّ من الدرس نفسه عند كل طلب قائمة.
 */
export type PlaybackScope = 'watch' | 'review' | 'preview';

export interface PlaybackClaims {
  /** معرّف الرفعة */
  u: string;
  /** المستخدم الذي صدرت له الجلسة — للتدقيق والسجلات */
  s: string;
  /** ثوانٍ منذ الحقبة */
  e: number;
  /** `review`: معاينة أدمن/مرشد لمقطع لم يُعتمد بعد */
  k: PlaybackScope;
}

function sign(payload: string, secret: Buffer): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

export function signPlaybackToken(claims: PlaybackClaims, secret: Buffer): string {
  const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}

export type TokenProblem = 'malformed' | 'signature' | 'expired';

export function verifyPlaybackToken(
  token: string,
  secret: Buffer,
  nowSeconds = Math.floor(Date.now() / 1000),
): { claims: PlaybackClaims } | { problem: TokenProblem } {
  if (token.length > 600) return { problem: 'malformed' };
  const dot = token.indexOf('.');
  if (dot <= 0 || dot !== token.lastIndexOf('.')) return { problem: 'malformed' };
  const payload = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1), 'base64url');
  const expected = Buffer.from(sign(payload, secret), 'base64url');
  // يُقارن قبل فكّ الحمولة: حمولة غير موقّعة لا تُقرأ أصلاً.
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { problem: 'signature' };
  }
  let claims: PlaybackClaims;
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as PlaybackClaims;
  } catch {
    return { problem: 'malformed' };
  }
  if (
    typeof claims?.u !== 'string' ||
    typeof claims.s !== 'string' ||
    typeof claims.e !== 'number' ||
    (claims.k !== 'watch' && claims.k !== 'review' && claims.k !== 'preview')
  ) {
    return { problem: 'malformed' };
  }
  if (claims.e <= nowSeconds) return { problem: 'expired' };
  return { claims };
}
