import type { NextFunction, Request, Response } from 'express';
import { CACHE_NO_STORE } from './security-headers';

/**
 * ترويسات حافة الـAPI: CORS بقائمة أصول صريحة + منع التخزين.
 *
 * لماذا لا `app.enableCors`؟ لأن حزمة `cors` بـ`credentials: true` ترسل
 * `Access-Control-Allow-Credentials: true` على **كل** استجابة حتى حين لا توجد
 * ترويسة `Origin` أصلاً. ومع `Access-Control-Allow-Origin: *` التي يحقنها
 * الـCDN على الأصول الثابتة، يصير الاقتران هو ما رصده OWASP ZAP. القاعدة هنا:
 * **بلا `Origin` ⇒ بلا أي ترويسة CORS** — وهي الحالة الطبيعية في الإنتاج، إذ
 * تُقدَّم الواجهة والـAPI من نفس الأصل.
 */

const ALLOWED_METHODS = 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS';
const ALLOWED_HEADERS = 'Content-Type, Authorization';
const MAX_AGE = '600';

export function corsHeadersFor(
  origin: string | undefined,
  allowed: readonly string[],
): Record<string, string> {
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': ALLOWED_METHODS,
    'Access-Control-Allow-Headers': ALLOWED_HEADERS,
    'Access-Control-Max-Age': MAX_AGE,
  };
}

/** يضيف `Origin` إلى `Vary` بلا أن يمحو ما ضبطه غيرنا (مثل `Accept-Encoding`). */
export function appendVary(res: Response, value: string): void {
  const current = res.getHeader('Vary');
  const parts = String(current ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.some((part) => part.toLowerCase() === value.toLowerCase())) return;
  res.setHeader('Vary', [...parts, value].join(', '));
}

export function createApiEdgeMiddleware(allowed: readonly string[]) {
  return function apiEdge(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    // استجابات الـAPI تخصّ مستخدماً بعينه (المحفظة، الفواتير، /auth/me) —
    // لا يجوز أن تستقرّ في كاش مشترك أمام الخادم.
    res.setHeader('Cache-Control', CACHE_NO_STORE);
    // بدونها قد يخدم الـCDN استجابةً بترويسات أصلٍ آخر.
    appendVary(res, 'Origin');

    for (const [name, value] of Object.entries(
      corsHeadersFor(req.headers.origin, allowed),
    )) {
      res.setHeader(name, value);
    }

    // الطلب الاستطلاعي يُنهى هنا. أصل غير مصرَّح يحصل على 204 بلا ترويسات
    // سماح ⇒ يرفضه المتصفّح، وهو المطلوب.
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.setHeader('Content-Length', '0');
      res.end();
      return;
    }

    next();
  };
}
