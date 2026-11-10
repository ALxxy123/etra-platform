/**
 * TOTP (RFC 6238) فوق HOTP (RFC 4226) — دوالّ خالصة بلا حالة ولا اعتماديات.
 *
 * الإعدادات هي ما تفترضه تطبيقات المصادقة كلها (Google Authenticator،
 * Microsoft Authenticator، 1Password…): SHA-1، ٦ أرقام، نافذة ٣٠ ثانية.
 * تغيير أيٍّ منها يجعل بعض التطبيقات تولّد رموزاً لا تطابق بصمت.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** نافذة واحدة قبل وبعد: تتسامح مع انحراف ساعة الجوال دون فتح مجال للتخمين. */
export const TOTP_WINDOW = 1;

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    // نُبقي البتّات غير المستهلكة فقط، وإلا تجاوزت القيمة ٣٢ بتاً بصمت.
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error('invalid base32');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
    value &= (1 << bits) - 1;
  }
  return Buffer.from(out);
}

/** سرّ جديد: ١٦٠ بت كما توصي RFC 4226، بترميز base32 الذي تقرؤه التطبيقات. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpStep(nowMs: number): number {
  return Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
}

export function hotp(secret: Buffer, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', secret).update(message).digest();
  // القصّ الديناميكي (RFC 4226 §5.3): آخر نصف بايت يحدّد موضع ٣١ بتاً.
  const offset = digest.readUInt8(digest.length - 1) & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

/**
 * يعيد رقم النافذة التي طابقها الرمز، أو `null`.
 *
 * `afterStep` يرفض أي نافذة سبق قبول رمزها: الرمز صالح ٣٠ ثانية (و٩٠ مع
 * التسامح)، فمن التقطه من فوق الكتف أو من شاشة مشتركة لا يعيد استعماله.
 */
export function matchTotp(
  secretBase32: string,
  code: string,
  nowMs: number,
  afterStep: number | null = null,
): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const secret = base32Decode(secretBase32);
  const current = totpStep(nowMs);
  const given = Buffer.from(code);
  let matched: number | null = null;
  // لا خروج مبكر: كل النوافذ تُحسب دائماً فلا يدلّ الزمن على أيّها طابق.
  for (let delta = -TOTP_WINDOW; delta <= TOTP_WINDOW; delta += 1) {
    const step = current + delta;
    const expected = Buffer.from(hotp(secret, step));
    const equal = timingSafeEqual(expected, given);
    if (equal && (afterStep === null || step > afterStep) && matched === null) {
      matched = step;
    }
  }
  return matched;
}

/** رابط `otpauth://` الذي يحمله رمز QR — الصيغة التي تفهمها كل التطبيقات. */
export function totpKeyUri(input: {
  secret: string;
  account: string;
  issuer: string;
}): string {
  const label = `${encodeURIComponent(input.issuer)}:${encodeURIComponent(input.account)}`;
  const params = new URLSearchParams({
    secret: input.secret,
    issuer: input.issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

// ---- تشفير السرّ في القاعدة ----

/**
 * مفتاح AES-256 مشتقّ بـHKDF من سرّ الخادم. الاشتقاق (لا السرّ نفسه) يفصل
 * هذا الاستعمال عن توقيع الرموز: تسريب أحدهما لا يكشف الآخر.
 */
export function deriveTotpKey(serverSecret: string): Buffer {
  return Buffer.from(
    hkdfSync('sha256', serverSecret, 'etra-totp', 'totp-secret-at-rest:v1', 32),
  );
}

export function encryptTotpSecret(secret: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), data]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
    .join('.');
}

/** @returns السرّ، أو `null` إن تغيّر المفتاح أو عُبث بالنصّ المشفَّر. */
export function decryptTotpSecret(payload: string, key: Buffer): string | null {
  const [version, iv, tag, data] = payload.split('.');
  if (version !== 'v1' || !iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(iv, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(data, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}
