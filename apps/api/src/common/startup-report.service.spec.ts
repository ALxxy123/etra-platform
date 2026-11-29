import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { StartupReportService } from './startup-report.service';

function report(env: Record<string, string>): string {
  const lines: string[] = [];
  vi.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => {
    lines.push(String(message));
  });
  new StartupReportService({ get: (k: string) => env[k] } as never).onApplicationBootstrap();
  vi.restoreAllMocks();
  return lines.join('\n');
}

const CONFIGURED = {
  R2_ENDPOINT: 'https://acc.r2.cloudflarestorage.com',
  R2_ACCESS_KEY_ID: 'key',
  R2_SECRET_ACCESS_KEY: 'super-secret-value',
  R2_BUCKET_NAME: 'etra-files',
  R2_PUBLIC_URL: 'https://files.etra.sa',
  STREAMPAY_WEBHOOK_SECRET: 'whsec_realsecret',
  PAYMENT_GATEWAY: 'streampay',
  SNDR_API_KEY: 'mail-key',
  SENTRY_DSN: 'https://abc@o1.ingest.sentry.io/1',
};

describe('StartupReportService', () => {
  it('يُظهر التخزين مهيّأً باسم الحاوية ونطاق العرض', () => {
    const out = report(CONFIGURED);

    expect(out).toContain('etra-files → files.etra.sa');
    expect(out).toContain('سرّ webhook مضبوط');
  });

  it('لا يطبع أي سرّ ولا جزءاً منه', () => {
    const out = report(CONFIGURED);

    for (const secret of [
      'super-secret-value',
      'whsec_realsecret',
      'mail-key',
      'key',
      CONFIGURED.SENTRY_DSN,
    ]) {
      expect(out).not.toContain(secret);
    }
  });

  it('تابي: البيئة من بادئة المفتاح، والمفاتيح لا تُطبع', () => {
    const secrets = {
      TABBY_SECRET_KEY: 'sk_test_secretvalue',
      TABBY_PUBLIC_KEY: 'pk_test_publicvalue',
      TABBY_WEBHOOK_SECRET: 'tabby-webhook-secret',
      TABBY_QA_EMAILS: 'qa-one@example.test, qa-two@example.test',
    };
    const tabby = { ...secrets, TABBY_ENABLED: 'true', TABBY_MODE: 'sandbox' };
    const sandbox = report({ ...CONFIGURED, ...tabby });
    expect(sandbox).toContain('تقسيط تابي');
    expect(sandbox).toContain('تجريبي');
    // العدد لا البريد: قائمة الفحص بيانات شخصية.
    expect(sandbox).toContain('لحسابات الفحص (2)');
    for (const value of Object.values(secrets)) expect(sandbox).not.toContain(value);
    expect(sandbox).not.toContain('qa-one@example.test');

    expect(report({ ...CONFIGURED, ...tabby, TABBY_MODE: 'live' })).toContain('حيّ · للجميع');
    expect(
      report({ ...CONFIGURED, ...tabby, TABBY_WEBHOOK_SECRET: '' }),
    ).toContain('بلا سرّ webhook — كل إشعار يُرفض');
    expect(report(CONFIGURED)).toMatch(/تقسيط تابي\s+معطّل/);
    // مفاتيح بلا تفعيل صريح: مطفأ.
    expect(report({ ...CONFIGURED, ...secrets })).toMatch(/تقسيط تابي\s+معطّل/);
  });

  it('ينبّه على تخزين بلا نطاق عرض — وهو عطل صامت', () => {
    const out = report({ ...CONFIGURED, R2_PUBLIC_URL: '' });

    expect(out).toContain('بلا نطاق عرض');
  });

  it('ينبّه على فيديو بلا مفتاح توقيع — روابط التشغيل تصير دائمة', () => {
    const unsigned = report({ ...CONFIGURED, BUNNY_STREAM_API_KEY: 'bunny' });
    expect(unsigned).toContain('روابط تشغيل غير موقّعة');

    const signed = report({
      ...CONFIGURED,
      BUNNY_STREAM_API_KEY: 'bunny',
      BUNNY_STREAM_TOKEN_KEY: 'token',
    });
    expect(signed).not.toContain('غير موقّعة');
  });

  it('البريد: يُظهر سلسلة التحويل، وينبّه حين لا احتياطي', () => {
    expect(report(CONFIGURED)).toContain('مهيّأ · SNDR · ⚠ بلا مزوّد احتياطي');
    const both = report({ ...CONFIGURED, RESEND_API_KEY: 're_secret' });
    expect(both).toContain('مهيّأ · SNDR ← Resend (تحويل تلقائي)');
    expect(both).not.toContain('re_secret');
    expect(report({ ...CONFIGURED, RESEND_API_KEY: 're', MAIL_PROVIDER_ORDER: 'resend' }))
      .toContain('Resend ← SNDR');
  });

  it('يقول صراحةً ماذا يحدث حين يغيب الإعداد', () => {
    const out = report({});

    expect(out).toContain('الرفع سيردّ «غير مهيّأ»');
    expect(out).toContain('كل حدث يُرفض');
    expect(out).toContain('لا رموز تحقق ولا إيصالات');
  });
});
