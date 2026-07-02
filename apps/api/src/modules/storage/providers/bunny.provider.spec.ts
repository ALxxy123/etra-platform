import { describe, expect, it, vi } from 'vitest';
import { BunnyVideoProvider } from './bunny.provider';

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
