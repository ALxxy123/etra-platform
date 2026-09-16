import { describe, expect, it } from 'vitest';
import { parseTrustProxy } from './trust-proxy';

describe('parseTrustProxy', () => {
  it('معطّل افتراضياً — لا تُصدَّق ترويسة X-Forwarded-For بلا قرار صريح', () => {
    for (const value of [undefined, '', '  ', 'false', '0']) {
      expect(parseTrustProxy(value), String(value)).toBe(false);
    }
  });

  it('يقبل عدد القفزات الموثوقة عدداً صحيحاً موجباً', () => {
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy(' 2 ')).toBe(2);
  });

  it('يقبل قائمة عناوين أو شبكات موثوقة كما هي', () => {
    expect(parseTrustProxy('10.0.0.0/8, 172.16.0.0/12')).toEqual([
      '10.0.0.0/8',
      '172.16.0.0/12',
    ]);
  });

  it('يرفض `true`: تصديق كل قفزة يجعل عنوان العميل مما يكتبه المهاجم', () => {
    expect(() => parseTrustProxy('true')).toThrow(/TRUST_PROXY/);
  });

  it('يرفض أعداداً غير صالحة بدل تخمين معناها', () => {
    for (const value of ['-1', '1.5', '99']) {
      expect(() => parseTrustProxy(value), value).toThrow(/TRUST_PROXY/);
    }
  });
});
