import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.validation';

const base = {
  DATABASE_URL: 'postgresql://app:secret@localhost:5432/etra',
  JWT_ACCESS_SECRET: 'a-production-grade-secret',
};

describe('validateEnv production payment safety', () => {
  it.each([undefined, 'mock', 'moyasar']) (
    'rejects an unsigned payment gateway in production (%s)',
    (gateway) => {
      expect(() =>
        validateEnv({
          ...base,
          NODE_ENV: 'production',
          ...(gateway ? { PAYMENT_GATEWAY: gateway } : {}),
        }),
      ).toThrow(/PAYMENT_GATEWAY|streampay/i);
    },
  );

  it('requires every StreamPay secret in production', () => {
    expect(() =>
      validateEnv({
        ...base,
        NODE_ENV: 'production',
        PAYMENT_GATEWAY: 'streampay',
        STREAMPAY_API_KEY: 'key',
        STREAMPAY_API_SECRET: 'secret',
      }),
    ).toThrow(/STREAMPAY_WEBHOOK_SECRET/);
  });

  it('accepts a fully configured signed production gateway', () => {
    expect(
      validateEnv({
        ...base,
        NODE_ENV: 'production',
        PAYMENT_GATEWAY: 'streampay',
        STREAMPAY_API_KEY: 'key',
        STREAMPAY_API_SECRET: 'secret',
        STREAMPAY_WEBHOOK_SECRET: 'webhook-secret',
      }).PAYMENT_GATEWAY,
    ).toBe('streampay');
  });
});

describe('validateEnv — تابي', () => {
  const production = {
    ...base,
    NODE_ENV: 'production',
    PAYMENT_GATEWAY: 'streampay',
    STREAMPAY_API_KEY: 'key',
    STREAMPAY_API_SECRET: 'secret',
    STREAMPAY_WEBHOOK_SECRET: 'webhook-secret',
  };

  it('غياب تابي كلياً مقبول — التقسيط اختياري', () => {
    expect(validateEnv(production).TABBY_SECRET_KEY).toBeUndefined();
  });

  /*
   * إعداد ناقص أسوأ من غيابه: مفتاح سرّي بلا سرّ webhook يعني جلسات تُفتح
   * ودفعات لا يُتحقَّق من إشعاراتها فتُرفض كلها.
   */
  it.each([
    [{ TABBY_SECRET_KEY: 'sk_test_x' }, /TABBY_PUBLIC_KEY/],
    [{ TABBY_PUBLIC_KEY: 'pk_test_x' }, /TABBY_SECRET_KEY/],
    [
      { TABBY_SECRET_KEY: 'sk_test_x', TABBY_PUBLIC_KEY: 'pk_test_x' },
      /TABBY_WEBHOOK_SECRET/,
    ],
  ])('يرفض إقلاع الإنتاج بإعداد تابي ناقص (%o)', (partial, missing) => {
    expect(() => validateEnv({ ...production, ...partial })).toThrow(missing);
  });

  it('يقبل إعداد تابي الكامل في الإنتاج', () => {
    const env = validateEnv({
      ...production,
      TABBY_SECRET_KEY: 'sk_x',
      TABBY_PUBLIC_KEY: 'pk_x',
      TABBY_WEBHOOK_SECRET: 'whs',
    });
    expect(env.TABBY_SECRET_KEY).toBe('sk_x');
  });

  it('الافتراضي: نطاق السعودية ورمز التاجر ETRA', () => {
    const env = validateEnv(base);
    expect(env.TABBY_API_BASE).toBe('https://api.tabby.sa');
    expect(env.TABBY_MERCHANT_CODE).toBe('ETRA');
  });
});
