import { KnowledgeCategory } from '@prisma/client';
import { z } from 'zod';
import {
  KNOWLEDGE_KEY_PATTERN,
  KNOWLEDGE_LOCALES,
  MAX_BODY_LENGTH,
  MAX_TITLE_LENGTH,
  toPlainText,
} from './knowledge-content';

/**
 * Safe retrieval of PUBLIC ETRA website content.
 *
 * Hard rules, enforced here and nowhere else configurable:
 *  - https only, host exactly `etra.sa` or `www.etra.sa` (no suffix matching, no IPs, no ports);
 *  - no credentials in the URL, no query string, no fragment;
 *  - a fixed list of public paths. Authenticated areas (`/student`, `/admin`, `/finance`, `/api`...),
 *    checkout, payment and verification pages are simply not on the list;
 *  - every redirect is re-validated against the same rules; redirects off the allowlist are refused;
 *  - the request carries no cookies and no Authorization header, a short timeout and a byte cap.
 *
 * Today https://etra.sa is a client-rendered application: an HTML fetch returns an empty shell. The
 * synchronizer therefore reports `unrenderable_shell` instead of inventing text, and consumes a public
 * JSON manifest (generated from the same sources that build the site) as soon as one is published.
 */

export const SYNC_ALLOWED_HOSTS: readonly string[] = ['etra.sa', 'www.etra.sa'];

/** The only paths the synchronizer may request. Adding one is a reviewed code change. */
export const SYNC_ALLOWED_PATHS: readonly string[] = [
  '/kb/public-content.json',
  '/privacy',
  '/terms',
  '/refund-policy',
  '/about',
];

export const SYNC_MANIFEST_URL = 'https://etra.sa/kb/public-content.json';

/** Page URL → knowledge identity, used only when a page is server-rendered with real text. */
export const SYNC_PAGE_TARGETS: ReadonlyArray<{
  url: string;
  key: string;
  locale: 'ar';
  category: KnowledgeCategory;
}> = [
  { url: 'https://etra.sa/privacy', key: 'privacy_policy', locale: 'ar', category: 'POLICY_LEGAL' },
  { url: 'https://etra.sa/terms', key: 'terms_and_conditions', locale: 'ar', category: 'POLICY_LEGAL' },
  { url: 'https://etra.sa/refund-policy', key: 'refund_policy', locale: 'ar', category: 'POLICY_FINANCIAL' },
  { url: 'https://etra.sa/about', key: 'about_etra', locale: 'ar', category: 'COMPANY' },
];

export const MAX_SOURCE_BYTES = 512_000;
export const SOURCE_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 2;

export type SourceRejection =
  | 'invalid_url'
  | 'scheme'
  | 'credentials'
  | 'port'
  | 'host'
  | 'path'
  | 'query'
  | 'fragment';

export class SourceNotAllowedError extends Error {
  constructor(readonly reason: SourceRejection) {
    super(`source_not_allowed:${reason}`);
  }
}

export function assertAllowedSourceUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SourceNotAllowedError('invalid_url');
  }
  if (url.protocol !== 'https:') throw new SourceNotAllowedError('scheme');
  if (url.username || url.password) throw new SourceNotAllowedError('credentials');
  if (url.port) throw new SourceNotAllowedError('port');
  if (!SYNC_ALLOWED_HOSTS.includes(url.hostname.toLowerCase())) throw new SourceNotAllowedError('host');
  if (url.search) throw new SourceNotAllowedError('query');
  if (url.hash) throw new SourceNotAllowedError('fragment');
  // Exact match after URL normalisation: `/privacy/..%2fadmin` collapses to `/admin` and fails here.
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  if (!SYNC_ALLOWED_PATHS.includes(pathname)) throw new SourceNotAllowedError('path');
  return url;
}

export type FetchLike = (
  input: string,
  init: {
    method: 'GET';
    headers: Record<string, string>;
    redirect: 'manual';
    signal: AbortSignal;
  },
) => Promise<Response>;

export type SourceFetchFailure =
  | 'network_error'
  | 'timeout'
  | 'http_status'
  | 'content_type'
  | 'too_large'
  | 'too_many_redirects'
  | 'redirect_refused';

export class SourceFetchError extends Error {
  constructor(
    readonly reason: SourceFetchFailure,
    readonly status?: number,
  ) {
    super(`source_fetch_failed:${reason}`);
  }
}

export interface FetchedSource {
  url: string;
  status: number;
  contentType: 'text/html' | 'application/json';
  body: string;
}

async function readCapped(response: Response): Promise<string> {
  const advertised = Number(response.headers.get('content-length') ?? 0);
  if (advertised > MAX_SOURCE_BYTES) throw new SourceFetchError('too_large');
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > MAX_SOURCE_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new SourceFetchError('too_large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function fetchPublicSource(
  rawUrl: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<FetchedSource> {
  let current = assertAllowedSourceUrl(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let response: Response;
    try {
      response = await fetchImpl(current.toString(), {
        method: 'GET',
        // No cookies, no Authorization: this is an anonymous visitor's view of a public page.
        headers: { Accept: 'application/json, text/html;q=0.8', 'User-Agent': 'ETRA-KB-Sync/1.0' },
        redirect: 'manual',
        signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      throw new SourceFetchError(timedOut ? 'timeout' : 'network_error');
    }

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      const location = response.headers.get('location');
      if (!location) throw new SourceFetchError('redirect_refused', response.status);
      try {
        current = assertAllowedSourceUrl(new URL(location, current).toString());
      } catch {
        throw new SourceFetchError('redirect_refused', response.status);
      }
      continue;
    }

    if (response.status !== 200) {
      await response.body?.cancel().catch(() => undefined);
      throw new SourceFetchError('http_status', response.status);
    }
    const type = (response.headers.get('content-type') ?? '').toLowerCase();
    const contentType = type.startsWith('application/json')
      ? 'application/json'
      : type.startsWith('text/html')
        ? 'text/html'
        : null;
    if (!contentType) {
      await response.body?.cancel().catch(() => undefined);
      throw new SourceFetchError('content_type', response.status);
    }
    return { url: current.toString(), status: response.status, contentType, body: await readCapped(response) };
  }
  throw new SourceFetchError('too_many_redirects');
}

// ───────── interpretation ─────────

export const manifestSchema = z
  .object({
    schema: z.literal('etra-public-content/1'),
    pages: z
      .array(
        z
          .object({
            key: z.string().regex(KNOWLEDGE_KEY_PATTERN),
            locale: z.enum(KNOWLEDGE_LOCALES),
            category: z.nativeEnum(KnowledgeCategory),
            title: z.string().min(1).max(MAX_TITLE_LENGTH),
            text: z.string().min(1).max(MAX_BODY_LENGTH),
            sourceUrl: z.string().url().max(300),
            sourceFile: z.string().max(200).optional(),
          })
          .strip(),
      )
      .min(1)
      .max(50),
  })
  .strip();
export type ManifestPage = z.infer<typeof manifestSchema>['pages'][number];

export type InterpretedSource =
  | { kind: 'manifest'; pages: ManifestPage[] }
  | { kind: 'page'; url: string; title: string; text: string }
  | { kind: 'unrenderable_shell'; url: string; title: string | null }
  | { kind: 'invalid'; reason: 'not_json' | 'schema_mismatch' | 'page_url_not_allowed' };

/** A page whose visible text is shorter than this is a loading shell, not a document. */
export const MIN_RENDERED_TEXT = 400;
const SHELL_MARKERS = /جاري\s+تحميل|loading\.\.\.|enable javascript|id=["'](?:root|__next)["']\s*>\s*<\/div>/i;

export function interpretSource(fetched: FetchedSource): InterpretedSource {
  if (fetched.contentType === 'application/json') {
    let json: unknown;
    try {
      json = JSON.parse(fetched.body);
    } catch {
      return { kind: 'invalid', reason: 'not_json' };
    }
    const parsed = manifestSchema.safeParse(json);
    if (!parsed.success) return { kind: 'invalid', reason: 'schema_mismatch' };
    for (const page of parsed.data.pages) {
      try {
        assertAllowedSourceUrl(page.sourceUrl);
      } catch {
        return { kind: 'invalid', reason: 'page_url_not_allowed' };
      }
    }
    return { kind: 'manifest', pages: parsed.data.pages };
  }

  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(fetched.body);
  const title = titleMatch ? toPlainText(titleMatch[1] ?? '') : null;
  const withoutTitle = fetched.body.replace(/<title[^>]*>[\s\S]*?<\/title>/i, ' ');
  const text = toPlainText(withoutTitle);
  if (text.length < MIN_RENDERED_TEXT || (SHELL_MARKERS.test(fetched.body) && text.length < MIN_RENDERED_TEXT * 4)) {
    return { kind: 'unrenderable_shell', url: fetched.url, title };
  }
  return { kind: 'page', url: fetched.url, title: title ?? '', text };
}
