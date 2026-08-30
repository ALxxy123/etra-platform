import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * رابط التحقّق المطبوع على الشهادة يقصد **صفحةً يفتحها إنسان**.
 *
 * كان يشير إلى `/certificates/verify/:code` على الـAPI — وهي نقطة JSON. فمن
 * يفتح الرابط المطبوع على شهادة موظّف يرى `{"valid":true,…}` خاماً. وذلك
 * أسوأ من رابط معطّل: المعطّل يُقرأ خطأً عابراً، وهذا يُقرأ منصّةً غير جادّة
 * — في اللحظة الوحيدة التي تُعرض فيها إترا على جهة توظيف.
 */
describe('certificate verify URL', () => {
  // `import.meta` ممنوع هنا: هذه الحزمة تُبنى CommonJS.
  const service = readFileSync(
    resolve(
      process.cwd().endsWith('apps\api') || process.cwd().endsWith('apps/api')
        ? 'src/modules/certificates/certificates.service.ts'
        : 'apps/api/src/modules/certificates/certificates.service.ts',
    ),
    'utf8',
  );

  it('points at the public page, not the JSON endpoint', () => {
    expect(service).toContain('`${webOrigin}/verify/${cert.verificationCode}`');
    expect(service).not.toContain('/certificates/verify/${');
  });

  it('uses the same site origin the rest of the platform uses', () => {
    // عنوانان مختلفان للموقع في موضعين يعني رابطاً يعمل في بيئة ويسقط في أخرى.
    expect(service).toContain("this.config.get<string>('WEB_ORIGIN')");
    expect(service).toContain('BRAND.origin');
  });

  it('keeps the PDF link on the API, where the file actually is', () => {
    expect(service).toContain('/certificates/document/${verificationCode}/pdf');
  });
});
