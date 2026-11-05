import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.validation';

const base = {
  // بيئة تطوير محلية كما في `.env.example`: البوابة الوهمية تتطلب إعلانها صراحة.
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://app:secret@localhost:5432/etra',
  JWT_ACCESS_SECRET: 'a-production-grade-secret',
};

describe('live numeric environment regression', () => {
  const keys = ['LIVE_CLASSROOM_MAX_PARTICIPANTS', 'LIVE_MEETING_MAX_PARTICIPANTS', 'LIVE_MAX_CONCURRENT_ROOMS', 'LIVE_ROOM_RETENTION_DAYS'] as const;
  it.each(keys)('accepts decimal digit strings for %s', (key) => {
    expect(validateEnv({ ...base, [key]: '20' })[key]).toBe('20');
    expect(validateEnv({ ...base, [key]: '' })[key]).toBeUndefined();
  });
  it.each(keys)('rejects letters and non-integer strings for %s', (key) => {
    for (const value of ['d', 'ddd', '2d', '-1', '1.5', '1e2', 'NaN', 'Infinity', ' 20 ', '20\n']) {
      expect(() => validateEnv({ ...base, [key]: value })).toThrow(key);
    }
  });
});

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

  const sandboxQa = {
    TABBY_ENABLED: 'true',
    TABBY_MODE: 'sandbox',
    TABBY_SECRET_KEY: 'sk_test_x',
    TABBY_PUBLIC_KEY: 'pk_test_x',
    TABBY_WEBHOOK_SECRET: 'whs',
    TABBY_QA_EMAILS: 'qa@example.test',
  };

  it('غياب تابي كلياً مقبول — التقسيط اختياري ومطفأ افتراضاً', () => {
    const env = validateEnv(production);
    expect(env.TABBY_SECRET_KEY).toBeUndefined();
    expect(env.TABBY_ENABLED).toBe(false);
  });

  it('مفاتيح موجودة وتابي مطفأ: لا يُشترط شيء آخر', () => {
    const env = validateEnv({ ...production, TABBY_SECRET_KEY: 'sk_test_x' });
    expect(env.TABBY_ENABLED).toBe(false);
  });

  /*
   * إعداد ناقص أسوأ من غيابه: مفتاح سرّي بلا سرّ webhook يعني جلسات تُفتح
   * ودفعات لا يُتحقَّق من إشعاراتها فتُرفض كلها.
   */
  it.each(['TABBY_SECRET_KEY', 'TABBY_PUBLIC_KEY', 'TABBY_WEBHOOK_SECRET'] as const)(
    'تابي مفعّل في الإنتاج بلا %s ⇒ لا إقلاع',
    (missing) => {
      expect(() =>
        validateEnv({ ...production, ...sandboxQa, [missing]: '' }),
      ).toThrow(new RegExp(missing));
    },
  );

  // مفتاح تجريبي في وضع «حيّ» (أو العكس) = دفعات لا تُحصَّل أو تجارب تُحصَّل.
  it.each([
    [{ TABBY_MODE: 'live' }, /TABBY_MODE/],
    [{ TABBY_SECRET_KEY: 'sk_live_x' }, /TABBY_MODE/],
    [{ TABBY_PUBLIC_KEY: 'pk_live_x' }, /TABBY_MODE/],
  ])('يرفض تعارض وضع تابي مع بادئة المفاتيح (%o)', (override, error) => {
    expect(() => validateEnv({ ...production, ...sandboxQa, ...override })).toThrow(error);
  });

  /*
   * مفاتيح الاختبار على الإنتاج مقبولة لفحص تابي — لكن لا لعامة الطلاب:
   * طالبٌ يُكمل دفعة تجريبية يظنّ أنه دفع ولم يُحصَّل منه شيء.
   */
  it.each([{ TABBY_QA_EMAILS: '' }, { TABBY_QA_EMAILS: '*' }, { TABBY_QA_EMAILS: ' , ' }])(
    'الوضع التجريبي في الإنتاج يشترط قائمة فحص صريحة (%o)',
    (override) => {
      expect(() => validateEnv({ ...production, ...sandboxQa, ...override })).toThrow(
        /TABBY_QA_EMAILS/,
      );
    },
  );

  it('يقبل الوضع التجريبي المحصور، والحيّ بلا قائمة', () => {
    expect(validateEnv({ ...production, ...sandboxQa }).TABBY_MODE).toBe('sandbox');
    const live = validateEnv({
      ...production,
      ...sandboxQa,
      TABBY_MODE: 'live',
      TABBY_SECRET_KEY: 'sk_live_x',
      TABBY_PUBLIC_KEY: 'pk_live_x',
      TABBY_QA_EMAILS: '',
    });
    expect(live.TABBY_MODE).toBe('live');
    expect(live.TABBY_ENABLED).toBe(true);
  });

  it('خارج الإنتاج: «*» مسموح للتطوير المحلي', () => {
    expect(
      validateEnv({ ...base, ...sandboxQa, TABBY_QA_EMAILS: '*' }).TABBY_QA_EMAILS,
    ).toBe('*');
  });

  it('الافتراضي: نطاق السعودية ورمز التاجر ETRA ووضع تجريبي', () => {
    const env = validateEnv(base);
    expect(env.TABBY_API_BASE).toBe('https://api.tabby.sa');
    expect(env.TABBY_MERCHANT_CODE).toBe('ETRA');
    expect(env.TABBY_MODE).toBe('sandbox');
  });
});

describe('validateEnv — عزل معاينة الإرشاد', () => {
  it('المعاينة مطفأة افتراضاً', () => {
    expect(validateEnv(base).GUIDANCE_PREVIEW).toBe(false);
  });

  it('معاينة على قاعدة محلية ودفع وهمي ⇒ إقلاع', () => {
    expect(validateEnv({ ...base, GUIDANCE_PREVIEW: 'true' }).GUIDANCE_PREVIEW).toBe(true);
  });

  // أخطر الحالات: بيئة إنتاجية كاملة فُعّلت فيها المعاينة بالخطأ.
  it('معاينة فوق إعداد إنتاجي ⇒ لا إقلاع', () => {
    expect(() =>
      validateEnv({
        ...base,
        NODE_ENV: 'production',
        PAYMENT_GATEWAY: 'streampay',
        STREAMPAY_API_KEY: 'key',
        STREAMPAY_API_SECRET: 'secret',
        STREAMPAY_WEBHOOK_SECRET: 'webhook-secret',
        GUIDANCE_PREVIEW: 'true',
      }),
    ).toThrow(/guidance preview isolation[\s\S]*NODE_ENV=production[\s\S]*PAYMENT_GATEWAY/);
  });

  it('معاينة على قاعدة بعيدة غير مسموحة ⇒ لا إقلاع', () => {
    expect(() =>
      validateEnv({
        ...base,
        DATABASE_URL: 'postgresql://app:secret@db.remote.example:5432/etra',
        GUIDANCE_PREVIEW: 'true',
      }),
    ).toThrow(/DATABASE_URL host/);
  });
});

describe('validateEnv — البوابة الوهمية لا تُقلع بلا بيئة تطوير معلنة', () => {
  const { NODE_ENV: _omit, ...undeclared } = base;

  it('يرفض الوهمية حين يغيب NODE_ENV (الافتراضي development لا يكفي)', () => {
    expect(() => validateEnv(undeclared)).toThrow(/PAYMENT_GATEWAY=mock requires NODE_ENV/);
    expect(() => validateEnv({ ...undeclared, PAYMENT_GATEWAY: 'mock' })).toThrow(/PAYMENT_GATEWAY=mock requires NODE_ENV/);
    expect(() => validateEnv({ ...undeclared, NODE_ENV: '' })).toThrow();
  });

  it.each(['development', 'test'])('يقبل الوهمية مع NODE_ENV=%s صريحاً', (NODE_ENV) => {
    expect(validateEnv({ ...undeclared, NODE_ENV }).PAYMENT_GATEWAY).toBe('mock');
  });

  it('لا يمسّ بوابة حقيقية بلا NODE_ENV', () => {
    expect(validateEnv({ ...undeclared, PAYMENT_GATEWAY: 'moyasar' }).PAYMENT_GATEWAY).toBe('moyasar');
  });
});
