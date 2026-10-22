import { describe, expect, it } from 'vitest';
import { authCookieOptions, resolveSameSite } from './cookie-options';

const env = (extra: Record<string, string>): NodeJS.ProcessEnv =>
  extra as NodeJS.ProcessEnv;

describe('كوكي التجديد في الإنتاج', () => {
  const options = authCookieOptions(env({ NODE_ENV: 'production' }), 604_800_000);

  it('httpOnly وSecure وSameSite=Lax', () => {
    expect(options.httpOnly).toBe(true);
    expect(options.secure).toBe(true);
    expect(options.sameSite).toBe('lax');
  });

  it('مقيّدة بمسار المصادقة وبلا Domain (host-only)', () => {
    expect(options.path).toBe('/api/auth');
    expect(options).not.toHaveProperty('domain');
  });

  it('عمرها هو ما يُمرَّر (٧ أيام) وتنتهي بانتهائه', () => {
    expect(options.maxAge).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('بلا maxAge تكون كوكي جلسة (تُستعمل لمسحها)', () => {
    expect(authCookieOptions(env({ NODE_ENV: 'production' }))).not.toHaveProperty('maxAge');
  });
});

describe('SameSite', () => {
  it('افتراضياً Lax', () => {
    expect(resolveSameSite(undefined)).toBe('lax');
    expect(resolveSameSite('')).toBe('lax');
  });

  it('تُقبل القيم المعروفة بأي حالة أحرف', () => {
    expect(resolveSameSite('Strict')).toBe('strict');
    expect(resolveSameSite(' NONE ')).toBe('none');
  });

  it('القيمة المجهولة تعود Lax بدل أن تُكتب في الترويسة كما هي', () => {
    expect(resolveSameSite('relaxed')).toBe('lax');
  });

  it('SameSite=None تفرض Secure حتى خارج الإنتاج (وبأي حالة أحرف)', () => {
    for (const value of ['none', 'None', 'NONE']) {
      const options = authCookieOptions(env({ NODE_ENV: 'development', COOKIE_SAMESITE: value }));
      expect(options.sameSite).toBe('none');
      expect(options.secure).toBe(true);
    }
  });

  it('محلياً بلا Secure مع Lax ليعمل http://localhost', () => {
    expect(authCookieOptions(env({ NODE_ENV: 'development' })).secure).toBe(false);
  });
});
