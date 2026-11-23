/**
 * حمولة إشعار الجوال (Web Push) — ما يظهر على شاشة القفل كما في تطبيقات الجوال.
 *
 * الحمولة مشفّرة طرفاً لطرف بمفتاح الجهاز (p256dh)، فلا يقرؤها مزوّد الدفع
 * (Google/Apple). ما يظهر هو عنوان الإشعار ونصّه المختصر، ورابط يفتحه النقر.
 *
 * إشعارات «إرشاد إترا» الخاصة (`guidance-*`، `lab-submitted:*`) تُرشَّح داخل
 * الحساب حسب صلاحية التسجيل، وقد تُسحب بعد إنشائها — فلا يخرج نصّها إلى شاشة
 * القفل أبداً؛ يصلها تنبيه عام فقط.
 */

export type PushRole = 'STUDENT' | 'MENTOR' | 'ADMIN' | 'AMBASSADOR' | 'FINANCE' | string;

export type PushPayload = {
  v: 1;
  id: string;
  title: string;
  body: string;
  url: string;
  tag: string;
};

/** حدود آمنة: حمولة Web Push لا تتجاوز ~4KB، وشاشة القفل تقتطع ما يطول. */
export const PUSH_TITLE_MAX = 80;
export const PUSH_BODY_MAX = 180;

const PRIVATE_PREFIXES = ['guidance-', 'lab-submitted:'];
const GENERIC_TITLE = 'إشعار جديد من إترا';
const GENERIC_BODY = 'افتح إترا للاطلاع على التفاصيل.';

export function notificationsPath(role: PushRole | null | undefined): string {
  switch (role) {
    case 'ADMIN': return '/admin/notifications';
    case 'MENTOR': return '/mentor/notifications';
    case 'AMBASSADOR': return '/ambassador/notifications';
    case 'FINANCE': return '/finance';
    default: return '/student/notifications';
  }
}

/** يقتطع بالمحارف لا بالبايتات حتى لا يُكسر حرف عربي أو رمز تعبيري. */
function clip(value: string, max: number): string {
  const clean = value.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  const chars = Array.from(clean);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : clean;
}

/**
 * مسار داخل المنصة فقط. رابطٌ لأصلٍ آخر أو بصيغة `//host` يسقط — الإشعار لا
 * يصير بوابة تصيّد حتى لو حُفظ في بياناته رابط خارجي.
 */
export function internalPath(link: unknown, origin: string): string | null {
  if (typeof link !== 'string' || !link.trim()) return null;
  try {
    const base = new URL(origin);
    const url = new URL(link.trim(), base);
    if (url.origin !== base.origin || url.username || url.password) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

export function isPrivateNotice(dedupeKey: string | null | undefined): boolean {
  return !!dedupeKey && PRIVATE_PREFIXES.some((prefix) => dedupeKey.startsWith(prefix));
}

export function buildPushPayload(
  notification: { id: string; title: string; message: string; data: unknown; dedupeKey: string | null },
  role: PushRole | null | undefined,
  origin: string,
): PushPayload {
  const fallback = notificationsPath(role);
  if (isPrivateNotice(notification.dedupeKey)) {
    return { v: 1, id: notification.id, title: GENERIC_TITLE, body: GENERIC_BODY, url: fallback, tag: 'etra-private' };
  }
  const data = notification.data && typeof notification.data === 'object' && !Array.isArray(notification.data)
    ? notification.data as Record<string, unknown>
    : {};
  const waitlistSlug = data.kind === 'bootcamp_waitlist' && typeof data.slug === 'string' && data.slug
    ? `/bootcamps/${encodeURIComponent(data.slug)}`
    : null;
  return {
    v: 1,
    id: notification.id,
    title: clip(notification.title, PUSH_TITLE_MAX) || GENERIC_TITLE,
    body: clip(notification.message, PUSH_BODY_MAX),
    url: internalPath(data.link, origin) ?? waitlistSlug ?? fallback,
    tag: `etra-${notification.id}`,
  };
}

export function testPushPayload(role: PushRole | null | undefined, now = new Date()): PushPayload {
  return {
    v: 1,
    id: `test-${now.getTime()}`,
    title: 'إشعار تجريبي من إترا',
    body: 'وصل الإشعار! التنبيهات تعمل على هذا الجهاز.',
    url: notificationsPath(role),
    tag: 'etra-test',
  };
}
