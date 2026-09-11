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
  it('bounds a signed URL to the enrollment expiry second', () => {
    const provider = providerWith({ BUNNY_STREAM_LIBRARY_ID: 'library-1', BUNNY_STREAM_TOKEN_KEY: 'signing-key' });
    const expiry = new Date(Date.now() + 10_500);
    const url = new URL(provider.getPlaybackUrl('video-1', expiry));
    expect(Number(url.searchParams.get('expires'))).toBe(Math.floor(expiry.getTime() / 1000));
  });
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

/** مزوّد مهيّأ بالكامل — مكتبة ومفتاح، كما في الإنتاج. */
function configuredProvider() {
  return new BunnyVideoProvider({
    get: vi.fn((key: string) =>
      key === 'BUNNY_STREAM_LIBRARY_ID'
        ? 'library-1'
        : key === 'BUNNY_STREAM_API_KEY'
          ? 'secret-api-key'
          : undefined,
    ),
  } as never);
}

describe('BunnyVideoProvider.createUpload', () => {
  it('does not return the Bunny AccessKey to the browser', async () => {
    const provider = configuredProvider();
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

describe('BunnyVideoProvider.createTusUpload', () => {
  it('يوقّع التذكرة بصيغة Bunny ولا يسرّب المفتاح', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ guid: 'video-1' }),
      }),
    );

    const ticket = await configuredProvider().createTusUpload('درس ١');

    expect(ticket.endpoint).toBe('https://video.bunnycdn.com/tusupload');
    expect(ticket.videoId).toBe('video-1');
    expect(ticket.signature).toBe(
      createHash('sha256')
        .update(`library-1secret-api-key${ticket.expirationTime}video-1`)
        .digest('hex'),
    );
    // ما يصل المتصفّح لا يحوي المفتاح بأي صورة
    expect(JSON.stringify(ticket)).not.toContain('secret-api-key');
  });
});

describe('BunnyVideoProvider.getVideo', () => {
  it('يقرأ الحجم والمدة وحالة الترميز من Bunny', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi
          .fn()
          .mockResolvedValue({ length: 132, storageSize: 4096, status: 4 }),
      }),
    );

    await expect(configuredProvider().getVideo('video-1')).resolves.toEqual({
      sizeBytes: 4096,
      durationSeconds: 132,
      encoded: true,
    });
  });

  it('يعدّ الترميز غير مكتمل ما دام قيد المعالجة', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi
          .fn()
          .mockResolvedValue({ length: 0, storageSize: 10, status: 2 }),
      }),
    );

    await expect(configuredProvider().getVideo('v')).resolves.toMatchObject({
      encoded: false,
    });
  });
});

describe('BunnyVideoProvider.deleteVideo', () => {
  it('ينادي Bunny بـDELETE ومفتاح الوصول', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    await configuredProvider().deleteVideo('video-1');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://video.bunnycdn.com/library/library-1/videos/video-1',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('يرمي حين يفشل الحذف — الفشل يجب أن يُرى لا يُبتلع', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 500 }),
    );

    await expect(configuredProvider().deleteVideo('v')).rejects.toThrow();
  });
});

it('treats an already deleted video as successful cleanup', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));
  await expect(
    configuredProvider().deleteVideo('gone'),
  ).resolves.toBeUndefined();
});

it('matches orphan titles exactly rather than deleting partial search matches', async () => {
  const fetcher = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      totalItems: 2,
      items: [
        { guid: 'orphan', title: 'etra-upload:123' },
        { guid: 'other', title: 'etra-upload:123-other' },
      ],
    }),
  });
  vi.stubGlobal('fetch', fetcher);
  expect(
    await configuredProvider().findVideosByTitle('etra-upload:123'),
  ).toEqual(['orphan']);
  expect(new URL(fetcher.mock.calls[0]![0]).searchParams.get('search')).toBe(
    'etra-upload:123',
  );
});
