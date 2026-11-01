import { afterEach, describe, expect, it, vi } from 'vitest';
import { youtubeEmbedProblem } from './youtube-embed.check';

function respondWith(status: number) {
  const fetchMock = vi.fn(async () => new Response(null, { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('youtubeEmbedProblem', () => {
  it('يسأل oEmbed الرسمي عن الفيديو نفسه', async () => {
    const fetchMock = respondWith(200);
    await expect(youtubeEmbedProblem('x9MH1-uPnpI')).resolves.toBeNull();
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toContain('https://www.youtube.com/oembed?');
    expect(decodeURIComponent(url)).toContain('watch?v=x9MH1-uPnpI');
  });

  // ما أعادته YouTube فعلاً لـY1EHRVPcg4U — الفيديو الذي رآه الطلاب معطّلاً.
  it.each([401, 403])('%i = خاص أو ممنوع التضمين ⇒ يُرفض', async (status) => {
    respondWith(status);
    await expect(youtubeEmbedProblem('Y1EHRVPcg4U')).resolves.toContain('السماح بالتضمين');
  });

  it('404 = غير موجود ⇒ يُرفض', async () => {
    respondWith(404);
    await expect(youtubeEmbedProblem('AAAAAAAAAAA')).resolves.toContain('لم نجد');
  });

  it('يفتح عند الشك: عطل YouTube أو انقطاع الشبكة لا يمنع الحفظ', async () => {
    respondWith(429);
    await expect(youtubeEmbedProblem('x9MH1-uPnpI')).resolves.toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNRESET'); }));
    await expect(youtubeEmbedProblem('x9MH1-uPnpI')).resolves.toBeNull();
  });
});
