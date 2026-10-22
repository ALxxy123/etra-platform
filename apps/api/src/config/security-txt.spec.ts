import { describe, expect, it } from 'vitest';
import {
  SECURITY_TXT_PATH,
  buildSecurityTxt,
  normalizeContact,
  resolveExpires,
} from './security-txt';

const NOW = new Date('2026-10-22T11:30:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const env = (extra: Record<string, string>): NodeJS.ProcessEnv =>
  ({ WEB_ORIGIN: 'https://etra.sa', ...extra }) as NodeJS.ProcessEnv;

describe('security.txt — لا جهة اتصال مخترعة', () => {
  it('لا يُنتج ملفاً بلا SECURITY_CONTACT (⇒ 404)', () => {
    expect(buildSecurityTxt(env({}), NOW)).toBeNull();
    expect(buildSecurityTxt(env({ SECURITY_CONTACT: '   ' }), NOW)).toBeNull();
  });

  it('لا يُنتج ملفاً إذا كانت كل القيم غير صالحة', () => {
    expect(
      buildSecurityTxt(env({ SECURITY_CONTACT: 'not-an-email, http://x.sa' }), NOW),
    ).toBeNull();
  });

  it('المسار هو المسار المعياري RFC 9116', () => {
    expect(SECURITY_TXT_PATH).toBe('/.well-known/security.txt');
  });
});

describe('security.txt — الصيغة', () => {
  it('يكتب Contact وExpires وCanonical بصيغة RFC 9116', () => {
    const body = buildSecurityTxt(
      env({ SECURITY_CONTACT: 'security@example.sa' }),
      NOW,
    );
    expect(body).toBe(
      [
        'Contact: mailto:security@example.sa',
        `Expires: ${new Date(Math.floor(NOW.getTime() / DAY) * DAY + 182 * DAY).toISOString()}`,
        'Canonical: https://etra.sa/.well-known/security.txt',
        '',
      ].join('\n'),
    );
  });

  it('يقبل أكثر من جهة، الأولى هي المفضّلة، ويضيف Policy واللغات عند ضبطها', () => {
    const body = buildSecurityTxt(
      env({
        SECURITY_CONTACT: 'mailto:sec@example.sa, https://example.sa/report, tel:+966500000000',
        SECURITY_POLICY_URL: 'https://example.sa/disclosure',
        SECURITY_PREFERRED_LANGUAGES: 'ar, en, bad lang!',
      }),
      NOW,
    )!;
    const lines = body.trim().split('\n');
    expect(lines.slice(0, 3)).toEqual([
      'Contact: mailto:sec@example.sa',
      'Contact: https://example.sa/report',
      'Contact: tel:+966500000000',
    ]);
    expect(body).toContain('Preferred-Languages: ar, en\n');
    expect(body).toContain('Policy: https://example.sa/disclosure\n');
  });

  it('لا يكتب Canonical إلا لأصل HTTPS', () => {
    const body = buildSecurityTxt(
      { WEB_ORIGIN: 'http://localhost:3000', SECURITY_CONTACT: 'a@b.sa' } as NodeJS.ProcessEnv,
      NOW,
    )!;
    expect(body).not.toContain('Canonical');
  });

  it('يتجاهل Policy غير HTTPS', () => {
    const body = buildSecurityTxt(
      env({ SECURITY_CONTACT: 'a@b.sa', SECURITY_POLICY_URL: 'http://insecure.sa/p' }),
      NOW,
    )!;
    expect(body).not.toContain('Policy');
  });
});

describe('security.txt — الحقن والتحقق', () => {
  it('يرفض أي حرف تحكّم (حقن حقول في الملف)', () => {
    expect(normalizeContact('a@b.sa\nContact: mailto:evil@x.sa')).toBeNull();
    expect(normalizeContact('a@b.sa\r\nExpires: 2099-01-01')).toBeNull();
    expect(normalizeContact('https://x.sa/a\nb')).toBeNull();
  });

  it('يرفض مخططات غير مسموحة', () => {
    expect(normalizeContact('javascript:alert(1)')).toBeNull();
    expect(normalizeContact('http://x.sa')).toBeNull();
    expect(normalizeContact('ftp://x.sa')).toBeNull();
    expect(normalizeContact('tel:0500000000')).toBeNull();
  });

  it('يطبّع البريد المجرّد إلى mailto', () => {
    expect(normalizeContact(' Security@Example.sa ')).toBe('mailto:Security@Example.sa');
  });
});

describe('security.txt — Expires', () => {
  it('يقبل تاريخاً مستقبلياً ضمن سنة', () => {
    const wanted = new Date(NOW.getTime() + 200 * DAY);
    expect(resolveExpires(wanted.toISOString(), NOW).toISOString()).toBe(wanted.toISOString());
  });

  it.each([
    ['ماضٍ', '2020-01-01T00:00:00Z'],
    ['أبعد من سنة', '2030-01-01T00:00:00Z'],
    ['غير صالح', 'soon'],
    ['غائب', ''],
  ])('يحسب تلقائياً (٦ أشهر) حين التاريخ %s', (_label, raw) => {
    const resolved = resolveExpires(raw, NOW).getTime();
    expect(resolved).toBeGreaterThan(NOW.getTime() + 180 * DAY);
    expect(resolved).toBeLessThanOrEqual(NOW.getTime() + 183 * DAY);
  });
});
