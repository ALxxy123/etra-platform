import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { BunnyVideoProvider } from './bunny.provider';

/** مزوّد بتهيئة مصغّرة — المفاتيح الغائبة تعود `undefined` كما في الإنتاج. */
function providerWith(config: Record<string, string>) {
  return new BunnyVideoProvider({
    get: vi.fn((key: string) => config[key]),
  } as never);
}

describe('BunnyVideoProvider.getPlaybackUrl', () => {
  it('يوقّع الرابط بمهلة انتهاء حين يكون مفتاح التوقيع مهيّأً', () => {
    const provider = providerWith({
      BUNNY_STREAM_LIBRARY_ID: 'library-1',
      BUNNY_STREAM_TOKEN_KEY: 'signing-key',
    });

    const url = new URL(provider.getPlaybackUrl('video-1'));
    const expires = Number(url.searchParams.get('expires'));

    expect(url.origin + url.pathname).toBe(
      'https://iframe.mediadelivery.net/embed/library-1/video-1',
    );
    // الرابط المسرَّب يموت — لا يعمل إلى الأبد كما كان
    expect(expires).toBeGreaterThan(Math.floor(Date.now() / 1000));
    expect(url.searchParams.get('token')).toBe(
      createHash('sha256').update(`signing-keyvideo-1${expires}`).digest('hex'),
    );
  });

  it('يعود إلى الرابط الخام حين لا يكون مفتاح التوقيع مهيّأً', () => {
    // التوقيع خطوة تشغيلية في لوحة Bunny؛ غيابه لا يجوز أن يعطّل التشغيل.
    const provider = providerWith({ BUNNY_STREAM_LIBRARY_ID: 'library-1' });

    expect(provider.getPlaybackUrl('video-1')).toBe(
      'https://iframe.mediadelivery.net/embed/library-1/video-1',
    );
  });
});

describe('BunnyVideoProvider.createUpload', () => {
  it('does not return the Bunny AccessKey to the browser', async () => {
    const provider = new BunnyVideoProvider({
      get: vi.fn((key: string) =>
        key === 'BUNNY_STREAM_LIBRARY_ID'
          ? 'library-1'
          : key === 'BUNNY_STREAM_API_KEY'
            ? 'secret-api-key'
            : undefined,
      ),
    } as never);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ guid: 'video-1' }),
      }),
    );

    const result = await provider.createUpload('Secure upload');

    expect(result.headers).not.toHaveProperty('AccessKey');
  });
});
