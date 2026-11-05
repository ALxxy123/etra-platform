import { describe, expect, it } from 'vitest';
import { envSchema, validateEnv } from '../../config/env.validation';

const base = {
  // بوابة حقيقية لا وهمية: هذه الاختبارات تفحص قاعدة المساعد وحدها مع NODE_ENV
  // غائب، والوهمية بلا NODE_ENV معلن مرفوضة بقاعدتها المستقلّة.
  PAYMENT_GATEWAY: 'moyasar',
  DATABASE_URL:
    'postgresql://local:local@127.0.0.1:55432/etra_ai_support_sandbox',
  JWT_ACCESS_SECRET: 'only-a-synthetic-test-secret',
};
describe('AI support environment defaults and limits', () => {
  it('boots off without a key, including a blank example key', () => {
    for (const key of [undefined, '', '   ']) {
      const env = envSchema.parse({ ...base, OPENROUTER_API_KEY: key });
      expect(env.AI_SUPPORT_MODE).toBe('off');
      expect(env.OPENROUTER_API_KEY).toBeUndefined();
      expect(env.MESSAGE_CHANNEL_PROVIDER).toBe('none');
      expect(env.AI_SUPPORT_MAX_TOOL_CALLS).toBe(3);
      expect(env.AI_SUPPORT_MAX_TURNS).toBe(3);
    }
  });
  it.each([
    ['AI_SUPPORT_MODE', 'live'],
    ['OPENROUTER_MODEL', 'unreviewed/model'],
    ['AI_SUPPORT_MAX_COMPLETION_TOKENS', '1001'],
    ['AI_SUPPORT_MAX_COMPLETION_TOKENS', '0'],
    ['AI_SUPPORT_MAX_TOOL_CALLS', '6'],
    ['AI_SUPPORT_MAX_TOOL_CALLS', '0'],
    ['AI_SUPPORT_MAX_TURNS', '5'],
    ['AI_SUPPORT_MAX_TURNS', '1'],
    ['AI_SUPPORT_REQUEST_TIMEOUT_MS', '30001'],
    ['AI_SUPPORT_REQUEST_TIMEOUT_MS', '-1'],
    ['AI_SUPPORT_CONVERSATION_TIMEOUT_MS', '60001'],
    ['AI_SUPPORT_CONVERSATION_TIMEOUT_MS', 'NaN'],
  ])('rejects unsafe %s=%s', (key, value) => {
    expect(envSchema.safeParse({ ...base, [key]: value }).success).toBe(false);
  });
});

describe('AI support sandbox mode needs an explicit non-production NODE_ENV', () => {
  const production = {
    ...base,
    NODE_ENV: 'production',
    PAYMENT_GATEWAY: 'streampay',
    STREAMPAY_API_KEY: 'synthetic-key',
    STREAMPAY_API_SECRET: 'synthetic-secret',
    STREAMPAY_WEBHOOK_SECRET: 'synthetic-webhook-secret',
  };

  it('boots in production with the feature off, unset or blank, with or without a key', () => {
    for (const extra of [
      {},
      { AI_SUPPORT_MODE: 'off' },
      { AI_SUPPORT_MODE: '' },
      { AI_SUPPORT_MODE: 'off', OPENROUTER_API_KEY: 'synthetic-key-0123456789' },
    ]) {
      expect(validateEnv({ ...production, ...extra }).AI_SUPPORT_MODE).toBe(
        'off',
      );
    }
  });

  const explicitOnly = /AI_SUPPORT_MODE=test requires NODE_ENV to be explicitly/;

  it('refuses to start in production when test mode is requested, with or without a key', () => {
    for (const extra of [
      { AI_SUPPORT_MODE: 'test' },
      { AI_SUPPORT_MODE: 'test', OPENROUTER_API_KEY: 'synthetic-key-0123456789' },
    ]) {
      expect(() => validateEnv({ ...production, ...extra })).toThrow(
        explicitOnly,
      );
    }
  });

  // The schema defaults a missing NODE_ENV to "development"; a production deploy that
  // forgot NODE_ENV must not be able to slip test mode through that default.
  it('refuses test mode when NODE_ENV is missing, blank, whitespace, mis-cased or invalid', () => {
    const withoutNodeEnv: Record<string, unknown> = {
      ...base,
      AI_SUPPORT_MODE: 'test',
    };
    expect(() => validateEnv(withoutNodeEnv)).toThrow(explicitOnly);
    expect(() =>
      validateEnv({ ...withoutNodeEnv, OPENROUTER_API_KEY: 'synthetic-key-0123456789' }),
    ).toThrow(explicitOnly);
    for (const NODE_ENV of ['', '   ', 'Production', 'prod', 'staging', null]) {
      expect(() => validateEnv({ ...withoutNodeEnv, NODE_ENV })).toThrow();
    }
    expect(() => validateEnv({ ...withoutNodeEnv, NODE_ENV: 'Test' })).toThrow();
  });

  it('allows test mode only with NODE_ENV explicitly development or test', () => {
    for (const NODE_ENV of ['development', 'test']) {
      expect(
        validateEnv({ ...base, NODE_ENV, AI_SUPPORT_MODE: 'test' })
          .AI_SUPPORT_MODE,
      ).toBe('test');
    }
  });

  it('leaves the off mode untouched whatever NODE_ENV says, including a missing one', () => {
    for (const NODE_ENV of [undefined, '', 'development', 'test']) {
      const env = validateEnv({
        ...base,
        ...(NODE_ENV === undefined ? {} : { NODE_ENV }),
        AI_SUPPORT_MODE: 'off',
      });
      expect(env.AI_SUPPORT_MODE).toBe('off');
    }
    expect(validateEnv({ ...base }).AI_SUPPORT_MODE).toBe('off');
  });

  it('introduces no override variable: unknown activation flags do not change the outcome', () => {
    for (const flag of [
      'AI_SUPPORT_ALLOW_PRODUCTION_TEST',
      'AI_SUPPORT_ALLOW_PRODUCTION',
      'AI_SUPPORT_FORCE',
    ]) {
      expect(() =>
        validateEnv({ ...production, AI_SUPPORT_MODE: 'test', [flag]: 'true' }),
      ).toThrow(explicitOnly);
    }
  });
});
