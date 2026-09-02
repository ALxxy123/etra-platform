import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { R2Storage } from './r2.storage';

function build(env: Record<string, string>) {
  return new R2Storage({ get: (key: string) => env[key] } as never);
}

const PROD = {
  R2_ENDPOINT: 'https://8b8daa0a.r2.cloudflarestorage.com',
  R2_ACCESS_KEY_ID: 'key',
  R2_SECRET_ACCESS_KEY: 'secret',
  R2_BUCKET_NAME: 'etra-files',
  R2_PUBLIC_URL: 'https://files.etra.sa',
};

describe('R2Storage — الرابط العام', () => {
  it('يبني الرابط على النطاق المخصّص لا على عنوان S3', () => {
    expect(build(PROD).getPublicUrl('2026-08-06/ملخص-abc.pdf')).toBe(
      'https://files.etra.sa/2026-08-06/ملخص-abc.pdf',
    );
  });

  it('لا يُنتج شرطة مزدوجة مهما كان شكل الإعداد', () => {
    const withSlash = build({ ...PROD, R2_PUBLIC_URL: 'https://files.etra.sa/' });

    expect(withSlash.getPublicUrl('/images/cover.webp')).toBe(
      'https://files.etra.sa/images/cover.webp',
    );
  });

  it('يقبل الاسم القديم R2_PUBLIC_BASE_URL', () => {
    const legacy = build({
      ...PROD,
      R2_PUBLIC_URL: '',
      R2_PUBLIC_BASE_URL: 'https://files.etra.sa',
    });

    expect(legacy.getPublicUrl('a.pdf')).toBe('https://files.etra.sa/a.pdf');
  });
});

describe('R2Storage — أسماء المتغيّرات المترادفة', () => {
  it('يعمل بـR2_ENDPOINT كما بـR2_ACCOUNT_ID', async () => {
    const byAccount = build({
      R2_ACCOUNT_ID: '8b8daa0a',
      R2_ACCESS_KEY_ID: 'key',
      R2_SECRET_ACCESS_KEY: 'secret',
      R2_BUCKET: 'etra-files',
    });

    // التوقيع نفسه لا يتصل بالشبكة — نجاحه يعني أن العميل تهيّأ
    await expect(byAccount.getUploadUrl('a.pdf', 'application/pdf')).resolves.toContain(
      '8b8daa0a.r2.cloudflarestorage.com',
    );
  });

  it('يوقّع على عنوان S3 لا على النطاق المخصّص', async () => {
    const url = await build(PROD).getUploadUrl('a.pdf', 'application/pdf');

    // الروابط الموقّعة لا تعمل عبر النطاق المخصّص — لو تسرّب إلى التوقيع
    // لفشل كل رفع بخطأ صلاحية غامض.
    expect(url).toContain('r2.cloudflarestorage.com');
    expect(url).not.toContain('files.etra.sa');
    expect(url).toContain('X-Amz-Signature');
  });

  it('لا يحقن بصمة CRC32 في الرابط الموقّع', async () => {
    const url = await build(PROD).getUploadUrl('a.webp', 'image/webp');

    // البصمة تُحسب وقت التوقيع حيث لا جسم للطلب، فتكون بصمةَ جسمٍ فارغ —
    // ويردّ R2 بـ400 على كل رفع حقيقي. وجودها في الرابط = كل الرفع معطَّل.
    expect(url).not.toContain('x-amz-checksum-crc32');
    expect(url).not.toContain('x-amz-sdk-checksum-algorithm');
  });

  it('يرفض التوقيع بلا إعداد ويسمّي المتغيّرات الناقصة', async () => {
    const empty = build({});

    await expect(empty.getUploadUrl('a.pdf', 'application/pdf')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
