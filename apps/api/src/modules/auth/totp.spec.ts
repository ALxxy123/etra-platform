import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  decryptTotpSecret,
  deriveTotpKey,
  encryptTotpSecret,
  generateTotpSecret,
  hotp,
  matchTotp,
  totpKeyUri,
  totpStep,
} from './totp';

/** سرّ متجهات RFC 6238 (SHA-1): النصّ ASCII «12345678901234567890». */
const RFC_SECRET = Buffer.from('12345678901234567890');
const RFC_SECRET_B32 = base32Encode(RFC_SECRET);

describe('TOTP (RFC 6238)', () => {
  // المتجهات الرسمية بثمانية أرقام؛ الستة هي آخر ستة منها (القسمة على 10^6).
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
  ])('يطابق متجه RFC عند T=%i', (seconds, expected) => {
    expect(hotp(RFC_SECRET, totpStep(seconds * 1000))).toBe(expected);
  });

  it('base32 يعود بالبايتات نفسها ويتسامح مع المسافات والأحرف الصغيرة', () => {
    expect(RFC_SECRET_B32).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode('gezd gnbv gy3t qojq gezd gnbv gy3t qojq')).toEqual(
      RFC_SECRET,
    );
    expect(() => base32Decode('not-base32-1!')).toThrow();
  });

  it('يولّد سرّاً من ١٦٠ بتاً', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(20);
    expect(generateTotpSecret()).not.toBe(secret);
  });

  it('يقبل النافذة الحالية والمجاورتين ويرفض ما بعدهما', () => {
    const now = 1111111111 * 1000;
    const step = totpStep(now);
    expect(matchTotp(RFC_SECRET_B32, hotp(RFC_SECRET, step), now)).toBe(step);
    expect(matchTotp(RFC_SECRET_B32, hotp(RFC_SECRET, step - 1), now)).toBe(
      step - 1,
    );
    expect(matchTotp(RFC_SECRET_B32, hotp(RFC_SECRET, step + 1), now)).toBe(
      step + 1,
    );
    expect(matchTotp(RFC_SECRET_B32, hotp(RFC_SECRET, step - 2), now)).toBeNull();
    expect(matchTotp(RFC_SECRET_B32, hotp(RFC_SECRET, step + 2), now)).toBeNull();
  });

  it('يرفض إعادة استعمال رمز نافذةٍ سبق قبولها', () => {
    const now = 1111111111 * 1000;
    const step = totpStep(now);
    const code = hotp(RFC_SECRET, step);
    expect(matchTotp(RFC_SECRET_B32, code, now, step)).toBeNull();
    expect(matchTotp(RFC_SECRET_B32, code, now, step - 1)).toBe(step);
  });

  it('يرفض ما ليس ستة أرقام', () => {
    const now = Date.now();
    for (const code of ['', '12345', '1234567', 'abcdef', '12 345']) {
      expect(matchTotp(RFC_SECRET_B32, code, now)).toBeNull();
    }
  });

  it('رابط otpauth يحمل المُصدر والحساب والإعدادات القياسية', () => {
    const uri = new URL(
      totpKeyUri({
        secret: RFC_SECRET_B32,
        account: 'admin@example.com',
        issuer: 'ETRA',
      }),
    );
    expect(uri.protocol).toBe('otpauth:');
    expect(decodeURIComponent(uri.pathname)).toContain('ETRA:admin@example.com');
    expect(uri.searchParams.get('secret')).toBe(RFC_SECRET_B32);
    expect(uri.searchParams.get('issuer')).toBe('ETRA');
    expect(uri.searchParams.get('digits')).toBe('6');
    expect(uri.searchParams.get('period')).toBe('30');
  });
});

describe('تشفير سرّ TOTP في القاعدة', () => {
  const key = deriveTotpKey('a-server-secret-of-enough-length');

  it('يشفّر ويفكّ، ولا يكرّر النصّ المشفَّر', () => {
    const first = encryptTotpSecret(RFC_SECRET_B32, key);
    const second = encryptTotpSecret(RFC_SECRET_B32, key);
    expect(first).not.toContain(RFC_SECRET_B32);
    expect(first).not.toBe(second);
    expect(decryptTotpSecret(first, key)).toBe(RFC_SECRET_B32);
  });

  it('يعيد null عند مفتاح مختلف أو نصّ معبوث به', () => {
    const payload = encryptTotpSecret(RFC_SECRET_B32, key);
    expect(decryptTotpSecret(payload, deriveTotpKey('another-secret'))).toBeNull();
    const parts = payload.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(decryptTotpSecret(parts.join('.'), key)).toBeNull();
    expect(decryptTotpSecret('garbage', key)).toBeNull();
  });
});
