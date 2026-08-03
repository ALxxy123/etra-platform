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
