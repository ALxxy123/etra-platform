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
