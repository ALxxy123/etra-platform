import { describe, expect, it, vi } from 'vitest';
import {
  MAX_SOURCE_BYTES,
  SourceFetchError,
  SourceNotAllowedError,
  assertAllowedSourceUrl,
  fetchPublicSource,
  interpretSource,
  type FetchLike,
  type FetchedSource,
} from './knowledge-source';

const html = (body: string, status = 200, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...extra } });

/** Exact markup shape of the live site today: a loading shell with a title and no body text. */
const LIVE_SHELL =
  '<!DOCTYPE html><html lang="ar"><head><title>الشروط والأحكام — إترا</title>' +
  '<script>self.__next_f=[]</script></head><body><div id="__next">جاري تحميل إترا...</div></body></html>';

describe('URL allowlist', () => {
  it.each([
    'https://etra.sa/privacy',
    'https://etra.sa/terms',
    'https://etra.sa/refund-policy',
    'https://etra.sa/about',
    'https://www.etra.sa/terms',
    'https://etra.sa/kb/public-content.json',
    'https://ETRA.SA/privacy/',
  ])('accepts %s', (url) => {
    expect(assertAllowedSourceUrl(url).hostname).toMatch(/etra\.sa$/);
  });

  it.each([
    ['http://etra.sa/privacy', 'scheme'],
    ['ftp://etra.sa/privacy', 'scheme'],
    ['https://etra.sa.evil.example/privacy', 'host'],
    ['https://evil-etra.sa/privacy', 'host'],
    ['https://sub.etra.sa/privacy', 'host'],
    // The "user-info trick": the real host is evil.example. Refused (as credentials) before any request.
    ['https://etra.sa@evil.example/privacy', 'credentials'],
    ['https://user:pass@etra.sa/privacy', 'credentials'],
    ['https://etra.sa:8443/privacy', 'port'],
    ['https://127.0.0.1/privacy', 'host'],
    ['https://[::1]/privacy', 'host'],
    ['https://169.254.169.254/latest/meta-data', 'host'],
    ['https://etra.sa/privacy?token=abc', 'query'],
    ['https://etra.sa/privacy#fragment', 'fragment'],
    ['https://etra.sa/admin', 'path'],
    ['https://etra.sa/student/invoices', 'path'],
    ['https://etra.sa/mentor/earnings', 'path'],
    ['https://etra.sa/finance', 'path'],
    ['https://etra.sa/api/users/me', 'path'],
    ['https://etra.sa/login', 'path'],
    ['https://etra.sa/payment/callback', 'path'],
    ['https://etra.sa/cart', 'path'],
    ['https://etra.sa/verify/ABC123', 'path'],
    ['https://etra.sa/privacy/../admin', 'path'],
    ['https://etra.sa/privacy/%2e%2e/admin', 'path'],
    ['https://etra.sa/privacy%2fx', 'path'],
    ['not a url', 'invalid_url'],
    ['', 'invalid_url'],
  ])('rejects %s (%s)', (url, reason) => {
    expect(() => assertAllowedSourceUrl(url)).toThrow(SourceNotAllowedError);
    try {
      assertAllowedSourceUrl(url);
    } catch (error) {
      expect((error as SourceNotAllowedError).reason).toBe(reason);
    }
  });
});

describe('fetchPublicSource', () => {
  it('sends an anonymous request: no cookies, no Authorization, manual redirects, a timeout signal', async () => {
    const seen: Array<Parameters<FetchLike>> = [];
    const fetchImpl: FetchLike = async (...args) => {
      seen.push(args);
      return html(LIVE_SHELL);
    };
    await fetchPublicSource('https://etra.sa/terms', fetchImpl);
    const [url, init] = seen[0]!;
    expect(url).toBe('https://etra.sa/terms');
    expect(init.method).toBe('GET');
    expect(init.redirect).toBe('manual');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const headerNames = Object.keys(init.headers).map((name) => name.toLowerCase());
    expect(headerNames).not.toContain('cookie');
    expect(headerNames).not.toContain('authorization');
  });

  it('follows a redirect that stays on the allowlist and re-validates the target', async () => {
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      calls.push(url);
      return url === 'https://etra.sa/privacy'
        ? new Response(null, { status: 301, headers: { location: 'https://www.etra.sa/terms' } })
        : html(LIVE_SHELL);
    };
    const result = await fetchPublicSource('https://etra.sa/privacy', fetchImpl);
    expect(calls).toEqual(['https://etra.sa/privacy', 'https://www.etra.sa/terms']);
    expect(result.url).toBe('https://www.etra.sa/terms');
  });

  it.each([
    'https://evil.example/steal',
    'http://etra.sa/privacy',
    'https://etra.sa/admin',
    'https://etra.sa/login?next=/admin',
    'https://169.254.169.254/',
  ])('refuses a redirect to %s and never requests it', async (target) => {
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      calls.push(url);
      return new Response(null, { status: 302, headers: { location: target } });
    };
    await expect(fetchPublicSource('https://etra.sa/privacy', fetchImpl)).rejects.toMatchObject({
      reason: 'redirect_refused',
    });
    expect(calls).toEqual(['https://etra.sa/privacy']);
  });

  it('gives up on redirect loops', async () => {
    const fetchImpl: FetchLike = async () =>
      new Response(null, { status: 302, headers: { location: 'https://etra.sa/terms' } });
    await expect(fetchPublicSource('https://etra.sa/privacy', fetchImpl)).rejects.toMatchObject({
      reason: 'too_many_redirects',
    });
  });

  it('never requests a URL that fails the allowlist in the first place', async () => {
    const fetchImpl = vi.fn<FetchLike>();
    await expect(fetchPublicSource('https://etra.sa/admin', fetchImpl)).rejects.toThrow(SourceNotAllowedError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects non-200 statuses, unexpected content types and oversized bodies', async () => {
    await expect(fetchPublicSource('https://etra.sa/terms', async () => html('x', 404))).rejects.toMatchObject({
      reason: 'http_status',
      status: 404,
    });
    await expect(
      fetchPublicSource('https://etra.sa/terms', async () => new Response('x', { headers: { 'content-type': 'application/pdf' } })),
    ).rejects.toMatchObject({ reason: 'content_type' });
    await expect(
      fetchPublicSource('https://etra.sa/terms', async () => html('x'.repeat(MAX_SOURCE_BYTES + 10))),
    ).rejects.toMatchObject({ reason: 'too_large' });
    await expect(
      fetchPublicSource('https://etra.sa/terms', async () => html('x', 200, { 'content-length': String(MAX_SOURCE_BYTES + 1) })),
    ).rejects.toMatchObject({ reason: 'too_large' });
  });

  it('maps network failures and timeouts to closed reasons without leaking the cause', async () => {
    await expect(
      fetchPublicSource('https://etra.sa/terms', async () => {
        throw new Error('getaddrinfo ENOTFOUND secret-internal-host');
      }),
    ).rejects.toSatisfy((error: SourceFetchError) => error.reason === 'network_error' && !error.message.includes('secret'));
    await expect(
      fetchPublicSource('https://etra.sa/terms', async () => {
        throw Object.assign(new Error('x'), { name: 'TimeoutError' });
      }),
    ).rejects.toMatchObject({ reason: 'timeout' });
  });
});

describe('interpretSource', () => {
  const fetched = (body: string, contentType: FetchedSource['contentType'] = 'text/html'): FetchedSource => ({
    url: 'https://etra.sa/terms',
    status: 200,
    contentType,
    body,
  });

  it('recognises the live client-rendered shell and refuses to invent text from it', () => {
    expect(interpretSource(fetched(LIVE_SHELL))).toEqual({
      kind: 'unrenderable_shell',
      url: 'https://etra.sa/terms',
      title: 'الشروط والأحكام — إترا',
    });
  });

  it('accepts a genuinely server-rendered page and drops scripts and the title from the text', () => {
    const paragraph = 'هذه سياسة مفصلة تشرح الحقوق والواجبات بوضوح تام. '.repeat(20);
    const result = interpretSource(
      fetched(`<html><head><title>الشروط</title><script>evil()</script></head><body><main><p>${paragraph}</p></main></body></html>`),
    );
    expect(result.kind).toBe('page');
    if (result.kind === 'page') {
      expect(result.title).toBe('الشروط');
      expect(result.text).not.toContain('evil');
      expect(result.text.length).toBeGreaterThan(400);
    }
  });

  const validPage = {
    key: 'refund_policy',
    locale: 'ar',
    category: 'POLICY_FINANCIAL',
    title: 'سياسة الاسترجاع',
    text: 'نص السياسة',
    sourceUrl: 'https://etra.sa/refund-policy',
  };

  it('parses a valid manifest', () => {
    const result = interpretSource(fetched(JSON.stringify({ schema: 'etra-public-content/1', pages: [validPage] }), 'application/json'));
    expect(result.kind).toBe('manifest');
  });

  it.each([
    ['broken JSON', '{nope', 'not_json'],
    ['wrong schema id', JSON.stringify({ schema: 'other', pages: [validPage] }), 'schema_mismatch'],
    ['no pages', JSON.stringify({ schema: 'etra-public-content/1', pages: [] }), 'schema_mismatch'],
    ['bad key', JSON.stringify({ schema: 'etra-public-content/1', pages: [{ ...validPage, key: 'Bad Key' }] }), 'schema_mismatch'],
    ['unknown locale', JSON.stringify({ schema: 'etra-public-content/1', pages: [{ ...validPage, locale: 'xx' }] }), 'schema_mismatch'],
    ['unknown category', JSON.stringify({ schema: 'etra-public-content/1', pages: [{ ...validPage, category: 'SECRETS' }] }), 'schema_mismatch'],
    ['oversized text', JSON.stringify({ schema: 'etra-public-content/1', pages: [{ ...validPage, text: 'x'.repeat(20_001) }] }), 'schema_mismatch'],
    ['page URL outside the allowlist', JSON.stringify({ schema: 'etra-public-content/1', pages: [{ ...validPage, sourceUrl: 'https://evil.example/x' }] }), 'page_url_not_allowed'],
    ['page URL on a private area', JSON.stringify({ schema: 'etra-public-content/1', pages: [{ ...validPage, sourceUrl: 'https://etra.sa/student/invoices' }] }), 'page_url_not_allowed'],
  ])('rejects a manifest with %s', (_name, body, reason) => {
    expect(interpretSource(fetched(body, 'application/json'))).toEqual({ kind: 'invalid', reason });
  });

  it('strips unknown manifest fields so extra data can never ride along', () => {
    const result = interpretSource(
      fetched(JSON.stringify({ schema: 'etra-public-content/1', pages: [{ ...validPage, studentEmail: 'a@b.c' }], extra: 1 }), 'application/json'),
    );
    expect(result.kind === 'manifest' && JSON.stringify(result.pages)).not.toContain('studentEmail');
  });
});
