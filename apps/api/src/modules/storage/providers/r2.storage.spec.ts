import { createHash, createHmac } from 'node:crypto';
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

// Independently verify SigV4 with dummy credentials: no upload or network access.
function uploadSignature(url: string, headers: Record<string, string>) {
  const request = new URL(url);
  const query = request.searchParams;
  const signedHeaders = query.get('X-Amz-SignedHeaders')!;
  const credentialScope = query.get('X-Amz-Credential')!.split('/').slice(1);
  const encode = (value: string) => encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  const canonicalQuery = [...query.entries()]
    .filter(([key]) => key !== 'X-Amz-Signature')
    .map(([key, value]) => [encode(key), encode(value)])
    .sort(([leftKey, leftValue], [rightKey, rightValue]) =>
      leftKey! < rightKey! ? -1 : leftKey! > rightKey! ? 1 :
        leftValue! < rightValue! ? -1 : leftValue! > rightValue! ? 1 : 0)
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
  const canonicalHeaders = signedHeaders.split(';').map((header) => {
    const value = header === 'host' ? request.host : headers[header];
    return `${header}:${value?.trim().replace(/\s+/g, ' ') ?? ''}\n`;
  }).join('');
  const canonicalRequest = [
    'PUT', request.pathname, canonicalQuery, canonicalHeaders, signedHeaders,
    query.get('X-Amz-Content-Sha256') ?? 'UNSIGNED-PAYLOAD',
  ].join('\n');
  const hash = (value: string) => createHash('sha256').update(value).digest('hex');
  let signingKey: Buffer = Buffer.from(`AWS4${PROD.R2_SECRET_ACCESS_KEY}`);
  for (const part of credentialScope) {
    signingKey = createHmac('sha256', signingKey).update(part).digest();
  }
  return createHmac('sha256', signingKey).update([
    'AWS4-HMAC-SHA256', query.get('X-Amz-Date'), credentialScope.join('/'),
    hash(canonicalRequest),
  ].join('\n')).digest('hex');
}

describe('R2Storage upload constraints', () => {
  it('signs the approved MIME type even for generic file uploads', async () => {
    const url = await build(PROD).getUploadUrl('a.pdf', 'application/pdf');
    const query = new URL(url).searchParams;
    expect(query.get('X-Amz-SignedHeaders')?.split(';')).toContain('content-type');
    expect(uploadSignature(url, { 'content-type': 'application/pdf' }))
      .toBe(query.get('X-Amz-Signature'));
    expect(uploadSignature(url, { 'content-type': 'text/html' }))
      .not.toBe(query.get('X-Amz-Signature'));
    expect(uploadSignature(url, {})).not.toBe(query.get('X-Amz-Signature'));
  });

  it('binds an image ticket to its exact approved byte length and MIME type', async () => {
    const url = await build(PROD).getUploadUrl('avatar.png', 'image/png', 1024);
    const query = new URL(url).searchParams;
    expect(query.get('X-Amz-SignedHeaders')?.split(';'))
      .toEqual(expect.arrayContaining(['content-type', 'content-length']));
    const headers = { 'content-type': 'image/png', 'content-length': '1024' };
    const signature = query.get('X-Amz-Signature');
    expect(uploadSignature(url, headers)).toBe(signature);
    expect(uploadSignature(url, { ...headers, 'content-type': 'text/html' }))
      .not.toBe(signature);
    expect(uploadSignature(url, { ...headers, 'content-length': '1025' }))
      .not.toBe(signature);
    expect(uploadSignature(url, { ...headers, 'content-length': '1023' }))
      .not.toBe(signature);
    expect(uploadSignature(url, { 'content-type': 'image/png' })).not.toBe(signature);
  });
});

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

describe('R2Storage.getSignedReadUrl — وسائط المحادثة الخاصة', () => {
  it('رابط قراءة موقّع على واجهة S3 لا على النطاق العام، يفرض النوع وطريقة العرض', async () => {
    const storage = build(PROD);
    const signingDate = new Date('2026-11-28T06:00:00Z');
    const url = new URL(await storage.getSignedReadUrl('chat-media/c-1/2026-11-28/a.jpg', {
      expiresInSeconds: 43_200,
      signingDate,
      contentType: 'image/jpeg',
      disposition: { type: 'attachment', fileName: 'صورة.jpg' },
    }));
    expect(url.origin).toContain('r2.cloudflarestorage.com');
    expect(url.origin).not.toContain('files.etra.sa');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('43200');
    expect(url.searchParams.get('X-Amz-Date')).toBe('20261128T060000Z');
    expect(url.searchParams.get('response-content-type')).toBe('image/jpeg');
    expect(url.searchParams.get('response-content-disposition')).toContain("filename*=UTF-8''");
  });

  it('نفس لحظة التوقيع تعطي الرابط نفسه', async () => {
    const storage = build(PROD);
    const options = { expiresInSeconds: 3_600, signingDate: new Date('2026-11-28T06:00:00Z') };
    expect(await storage.getSignedReadUrl('chat-media/k.mp4', options)).toBe(
      await storage.getSignedReadUrl('chat-media/k.mp4', options),
    );
  });
});