import type { Request } from 'express';

/**
 * ما يراه الخادم من سلسلة الوسطاء لهذا الطلب — دليلٌ لضبط `TRUST_PROXY`.
 *
 * `req.ip` بلا إعداد هو آخر وسيط لا العميل، والإعداد الخاطئ يصدّق عنواناً
 * يكتبه المهاجم (`trust-proxy.ts`). فالقرار يُبنى على هذه القراءة من طلبٍ
 * حقيقي عبر `etra.sa`، لا على تخمين طوبولوجيا CranL وBunny وCloudflare.
 *
 * للأدمن وحده: يكشف عناوين بنية داخلية.
 */
export function describeProxyChain(req: Request) {
  const header = (name: string) => {
    const value = req.headers[name];
    return Array.isArray(value) ? value.join(', ') : (value ?? null);
  };
  const forwardedFor = header('x-forwarded-for');
  return {
    ip: req.ip ?? null,
    socketAddress: req.socket?.remoteAddress ?? null,
    forwardedFor,
    forwardedHops: forwardedFor
      ? forwardedFor.split(',').map((hop) => hop.trim()).filter(Boolean).length
      : 0,
    cfConnectingIp: header('cf-connecting-ip'),
    realIp: header('x-real-ip'),
    via: header('via'),
    trustProxy: process.env.TRUST_PROXY?.trim() || 'false',
  };
}
