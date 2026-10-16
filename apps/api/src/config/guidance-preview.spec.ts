import { describe, expect, it } from 'vitest';
import {
  guidancePreviewViolations,
  isRecipientAllowed,
  type GuidancePreviewEnv,
} from './guidance-preview';

/** بيئة معاينة معزولة صالحة — كل اختبار يكسر شرطاً واحداً منها. */
const isolated: GuidancePreviewEnv = {
  NODE_ENV: 'development',
  GUIDANCE_PREVIEW: true,
  DATABASE_URL: 'postgresql://app:secret@localhost:55432/etra',
  PAYMENT_GATEWAY: 'mock',
  TABBY_ENABLED: false,
  TABBY_MODE: 'sandbox',
  MESSAGE_CHANNEL_PROVIDER: 'none',
};

describe('عزل معاينة الإرشاد', () => {
  it('المعاينة المطفأة لا تشترط شيئاً — ولو كانت البيئة إنتاجية', () => {
    expect(
      guidancePreviewViolations({
        ...isolated,
        GUIDANCE_PREVIEW: false,
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://u:p@db.prod.example:5432/etra',
        PAYMENT_GATEWAY: 'streampay',
      }),
    ).toEqual([]);
  });

  it('بيئة معزولة صالحة ⇒ لا مخالفات', () => {
    expect(guidancePreviewViolations(isolated)).toEqual([]);
  });

  it('ترفض NODE_ENV=production', () => {
    expect(guidancePreviewViolations({ ...isolated, NODE_ENV: 'production' })).toEqual([
      expect.stringMatching(/NODE_ENV=production/),
    ]);
  });

  it.each([
    'postgresql://u:p@130.0.0.1:40027/etra',
    'postgresql://u:p@db.cranl.example:5432/etra',
    'not a url',
  ])('ترفض قاعدة غير محلية وغير مسموحة صراحةً (%s)', (url) => {
    expect(guidancePreviewViolations({ ...isolated, DATABASE_URL: url })).toEqual([
      expect.stringMatching(/DATABASE_URL/),
    ]);
  });

  it('تقبل مضيف قاعدة اختبار مُدرجاً في القائمة (بلا حساسية حالة)', () => {
    expect(
      guidancePreviewViolations({
        ...isolated,
        DATABASE_URL: 'postgresql://u:p@Staging-DB.internal:5432/etra',
        GUIDANCE_PREVIEW_DB_HOSTS: 'staging-db.internal, other',
      }),
    ).toEqual([]);
  });

  it.each([
    'postgresql://u:p@localhost/etra?host=live.invalid',
    'postgresql://u:p@[::1]/etra?hostaddr=203.0.113.10',
    'postgresql://localhost:password@live.invalid/etra',
  ])('rejects alternate destinations concealed by a local-looking URL (%s)', (url) => {
    expect(guidancePreviewViolations({ ...isolated, DATABASE_URL: url })).toEqual([
      expect.stringMatching(/DATABASE_URL/),
    ]);
  });

  it('accepts IPv6 loopback while keeping userinfo separate from the host', () => {
    expect(guidancePreviewViolations({
      ...isolated, DATABASE_URL: 'postgresql://live.invalid:password@[::1]/etra',
    })).toEqual([]);
  });

  it.each(['streampay', 'moyasar'] as const)('ترفض بوابة دفع حقيقية (%s)', (gateway) => {
    expect(guidancePreviewViolations({ ...isolated, PAYMENT_GATEWAY: gateway })).toEqual([
      expect.stringMatching(/PAYMENT_GATEWAY/),
    ]);
  });

  it('ترفض تابي في الوضع الحيّ وتقبله تجريبياً', () => {
    expect(
      guidancePreviewViolations({ ...isolated, TABBY_ENABLED: true, TABBY_MODE: 'live' }),
    ).toEqual([expect.stringMatching(/TABBY_MODE/)]);
    expect(guidancePreviewViolations({ ...isolated, TABBY_ENABLED: true })).toEqual([]);
  });

  it('R2 مهيّأ بحاوية غير مسموحة ⇒ مخالفة، ومسموحة ⇒ مقبول', () => {
    const r2 = { ...isolated, R2_ACCESS_KEY_ID: 'k', R2_BUCKET_NAME: 'etra-files' };
    expect(guidancePreviewViolations(r2)).toEqual([expect.stringMatching(/R2/)]);
    expect(
      guidancePreviewViolations({ ...r2, GUIDANCE_PREVIEW_R2_BUCKETS: 'etra-files-test' }),
    ).toEqual([expect.stringMatching(/R2/)]);
    expect(
      guidancePreviewViolations({
        ...r2,
        R2_BUCKET_NAME: 'etra-files-test',
        GUIDANCE_PREVIEW_R2_BUCKETS: 'etra-files-test',
      }),
    ).toEqual([]);
  });

  it('مزوّد بريد مهيّأ بلا قائمة سماح ⇒ مخالفة', () => {
    expect(guidancePreviewViolations({ ...isolated, SNDR_API_KEY: 'key' })).toEqual([
      expect.stringMatching(/GUIDANCE_EMAIL_ALLOWLIST/),
    ]);
    expect(
      guidancePreviewViolations({
        ...isolated,
        SNDR_API_KEY: 'key',
        GUIDANCE_EMAIL_ALLOWLIST: '@etra.test',
      }),
    ).toEqual([]);
  });

  it('ترفض قناة واتساب — ترسل لأرقام حقيقية', () => {
    expect(
      guidancePreviewViolations({ ...isolated, MESSAGE_CHANNEL_PROVIDER: 'whatsapp' }),
    ).toEqual([expect.stringMatching(/MESSAGE_CHANNEL_PROVIDER/)]);
  });

  it('تعيد كل المخالفات دفعة واحدة لا أولها', () => {
    expect(
      guidancePreviewViolations({
        ...isolated,
        NODE_ENV: 'production',
        PAYMENT_GATEWAY: 'streampay',
        DATABASE_URL: 'postgresql://u:p@remote:5432/etra',
      }),
    ).toHaveLength(3);
  });
});

describe('قائمة سماح البريد', () => {
  const allow = ['qa@etra.sa', '@example.test'];

  it.each([
    ['qa@etra.sa', true],
    ['QA@Etra.sa', true],
    ['إترا <qa@etra.sa>', true],
    ['anyone@example.test', true],
    ['someone@etra.sa', false],
    ['a@sub.example.test', false],
    ['x@example.test.evil.com', false],
    ['not-an-email', false],
  ])('%s ⇒ %s', (to, expected) => {
    expect(isRecipientAllowed(to, allow)).toBe(expected);
  });

  it('قائمة فارغة لا تسمح لأحد', () => {
    expect(isRecipientAllowed('qa@etra.sa', [])).toBe(false);
  });
});
