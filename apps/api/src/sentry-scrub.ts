/**
 * تنقية حمولات المراقبة من الأسرار قبل مغادرتها الخادم.
 *
 * منفصل عن `instrument.ts` عمداً: ذاك ملف ذو أثر جانبي (يهيّئ الـSDK عند
 * استيراده)، وهذا دالة نقيّة يمكن اختبارها بلا تشغيل أي شيء.
 */

/** ترويسات لا تغادر الخادم أبداً حتى لو ظهرت في سياق الخطأ. */
const REDACTED_HEADERS = [
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-webhook-signature',
];

const REDACTED_KEY = /(password|secret|token|apikey|api_key|authorization)/i;

export function monitoringRequestUrl(url: string): string {
  return /\/admin\/ai-support\/test\/?(?:[?#]|$)/i.test(url)
    ? '/api/admin/ai-support/test'
    : url;
}

interface ScrubbableEvent {
  request?: {
    headers?: Record<string, unknown>;
    cookies?: unknown;
    data?: unknown;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export function scrubSentryEvent<T>(event: T): T {
  const request = (event as ScrubbableEvent).request;
  if (!request || typeof request !== 'object') return event;

  // Sandbox prompts must never become monitoring payloads, including serialized bodies.
  if (
    typeof request.url === 'string' &&
    monitoringRequestUrl(request.url) === '/api/admin/ai-support/test'
  ) {
    // Sentry also duplicates query parameters into query_string. Retain only
    // method and canonical route, rather than chasing future request fields.
    for (const key of Object.keys(request)) {
      if (key !== 'method' && key !== 'url') delete request[key];
    }
    delete (event as ScrubbableEvent).user;
    delete (event as ScrubbableEvent).breadcrumbs;
    delete (event as ScrubbableEvent).contexts;
    request.url = monitoringRequestUrl(request.url);
  }

  if (request.headers && typeof request.headers === 'object') {
    for (const header of REDACTED_HEADERS) delete request.headers[header];
  }
  delete request.cookies;

  if (request.data && typeof request.data === 'object') {
    const data = request.data as Record<string, unknown>;
    for (const key of Object.keys(data)) {
      if (REDACTED_KEY.test(key)) data[key] = '[redacted]';
    }
  }

  return event;
}
