import { createHash } from 'node:crypto';

/**
 * قواعد محادثات السفراء — دوال نقيّة تُختبر بلا قاعدة ولا Nest.
 *
 * نوعان من المحادثات:
 * - `GROUP`: «مجتمع سفراء إترا» — صفّ واحد، يقرؤه ويكتب فيه السفراء النشطون
 *   والمسؤولون.
 * - `DIRECT`: محادثة خاصة بين سفير واحد وصندوق الإدارة الموحّد.
 *
 * كل قرار صلاحية هنا يأخذ هوية المستخدم من الجلسة (JWT) لا من جسم الطلب.
 */

/** المعرّف الثابت لصفّ المجموعة (يُنشئه ملف الهجرة). */
export const AMBASSADOR_GROUP_THREAD_ID = 'a0b0c0d0-0000-4000-8000-00000000a001';

export const OFFICIAL_SENDER_NAME = 'إترا | ETRA';
export const ADMIN_TEAM_NAME = 'إدارة إترا';
export const GROUP_TITLE = 'مجتمع سفراء إترا | ETRA Ambassadors';

export const MESSAGE_MAX_LENGTH = 2000;
export const PAGE_SIZE = 40;
export const MAX_PAGE_SIZE = 100;
export const MAX_PINNED = 5;

/** حدود الإرسال للسفير: نافذة قصيرة ضد الإغراق، وتكرار النصّ نفسه. */
export const RATE_WINDOW_MS = 15_000;
export const RATE_WINDOW_LIMIT = 6;
export const DUPLICATE_WINDOW_MS = 60_000;

export const GROUP_RULES: readonly string[] = [
  'المجموعة رسمية وخاضعة لإشراف إدارة إترا، والرسائل المخالفة تُخفى.',
  'الاحترام أولاً: لا إساءة ولا تنمّر ولا محتوى غير لائق.',
  'لا إعلانات ولا روابط لا علاقة لها ببرنامج السفراء أو إترا.',
  'لا تشارك بيانات شخصية أو بنكية هنا — استعمل «تواصل مع الإدارة».',
  'لا تَعِد جمهورك بخصومات أو مزايا غير معلنة رسمياً من إترا.',
  'استعمل «إبلاغ» عند رؤية رسالة مخالفة بدل الرد عليها.',
];

export type ChatViewer = { id: string; isAdmin: boolean };

export type ChatMembership = 'ACTIVE' | 'SUSPENDED' | 'NONE';

// ───────────────────────────── الصلاحيات ─────────────────────────────

/** المجموعة: المسؤول، أو سفير عضويته نشطة. الموقوف لا يقرأ ولا يكتب. */
export function canAccessGroup(viewer: ChatViewer, membership: ChatMembership): boolean {
  return viewer.isAdmin || membership === 'ACTIVE';
}

/**
 * المحادثة الخاصة: صاحبها (ولو كان موقوفاً — هي قناته الوحيدة للاستفسار عن
 * الإيقاف)، أو أي مسؤول عبر صندوق الإدارة. لا سفير يصل لمحادثة غيره.
 */
export function canAccessDirect(
  viewer: ChatViewer,
  membership: ChatMembership,
  threadOwnerId: string,
): boolean {
  if (viewer.isAdmin) return true;
  return membership !== 'NONE' && viewer.id === threadOwnerId;
}

/** التقييد ينتهي تلقائياً بانقضاء وقته. */
export function isMuted(mutedUntil: Date | null | undefined, now: Date = new Date()): boolean {
  return Boolean(mutedUntil && mutedUntil.getTime() > now.getTime());
}

/** حذف الرسالة: كاتبها فقط. المسؤول «يُخفي» بمسار الإشراف المسجَّل لا يحذف. */
export function canDeleteOwn(viewer: ChatViewer, message: { senderId: string }): boolean {
  return message.senderId === viewer.id;
}

/** الرسالة الرسمية باسم إترا للمسؤول وحده — لا انتحال لهوية سفير أبداً. */
export function resolveSenderKind(
  viewer: ChatViewer,
  asOfficial: boolean | undefined,
): 'AMBASSADOR' | 'ADMIN' | 'OFFICIAL' {
  if (!viewer.isAdmin) return 'AMBASSADOR';
  return asOfficial ? 'OFFICIAL' : 'ADMIN';
}

// ───────────────────────────── نصّ الرسالة ─────────────────────────────

/**
 * تطبيع النص قبل الحفظ. النص يُخزَّن خاماً ويُعرض نصّاً (React يهرّبه)، فلا HTML
 * يُفسَّر أصلاً. ما يُزال هنا: محارف التحكّم، ومحارف قلب الاتجاه التي تُستعمل
 * لتزوير شكل رابط أو اسم (U+202A–U+202E و U+2066–U+2069).
 */
export function sanitizeBody(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[‪-‮⁦-⁩]/g, '')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

export type BodyRejection = 'EMPTY' | 'TOO_LONG' | 'UNSAFE_LINK';

export const BODY_REJECTION_MESSAGES: Record<BodyRejection, string> = {
  EMPTY: 'اكتب رسالة قبل الإرسال',
  TOO_LONG: `الرسالة أطول من الحدّ المسموح (${MESSAGE_MAX_LENGTH} حرف)`,
  UNSAFE_LINK:
    'الرسالة تحتوي رابطاً غير آمن. شارك روابط واضحة تبدأ بـ https وباسم نطاق معروف.',
};

const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
const DANGEROUS_SCHEME = /\b(?:javascript|vbscript|data|file|blob):/i;

/**
 * روابط تحمل علامات التصيّد المعروفة: مخطّط تنفيذي، بيانات دخول داخل الرابط،
 * عنوان IP بدل اسم نطاق، أو نطاق Punycode يقلّد حروفاً لاتينية.
 * «قدر الإمكان»: ليست قائمة سمعة، بل رفض للأشكال التي لا يحتاجها سفير شرعي.
 */
export function findUnsafeLink(body: string): string | null {
  if (DANGEROUS_SCHEME.test(body)) return 'scheme';
  for (const match of body.match(URL_PATTERN) ?? []) {
    let url: URL;
    try {
      url = new URL(match.startsWith('www.') ? `https://${match}` : match);
    } catch {
      return match;
    }
    if (url.username || url.password) return match;
    const host = url.hostname.toLowerCase();
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[')) return match;
    if (host.split('.').some((label) => label.startsWith('xn--'))) return match;
    if (!host.includes('.')) return match;
  }
  return null;
}

/** المسؤول معفى من فحص الروابط (يحتاج مشاركة روابط داخلية) لا من الطول. */
export function validateBody(body: string, opts: { isAdmin: boolean }): BodyRejection | null {
  if (!body) return 'EMPTY';
  if ([...body].length > MESSAGE_MAX_LENGTH) return 'TOO_LONG';
  if (!opts.isAdmin && findUnsafeLink(body)) return 'UNSAFE_LINK';
  return null;
}

/** مقارنة التكرار: نفس النص بعد توحيد المسافات والحالة. */
export function duplicateKey(body: string): string {
  return body.replace(/\s+/g, ' ').trim().toLowerCase();
}

export type RateDecision = 'OK' | 'TOO_FAST' | 'DUPLICATE';

/** قرار الإغراق من رسائل المرسل الأخيرة (الأحدث أولاً أو بأي ترتيب). */
export function rateDecision(
  recent: Array<{ body: string; createdAt: Date }>,
  body: string,
  now: Date = new Date(),
): RateDecision {
  const inWindow = recent.filter((m) => now.getTime() - m.createdAt.getTime() < RATE_WINDOW_MS);
  if (inWindow.length >= RATE_WINDOW_LIMIT) return 'TOO_FAST';
  const key = duplicateKey(body);
  const repeated = recent.some(
    (m) =>
      now.getTime() - m.createdAt.getTime() < DUPLICATE_WINDOW_MS &&
      duplicateKey(m.body) === key,
  );
  return repeated ? 'DUPLICATE' : 'OK';
}

// ───────────────────────────── غير المقروء ─────────────────────────────

/**
 * غير المقروء لمستخدم: الرسائل بعد آخر تسلسل قرأه، عدا رسائله هو وعدا المخفيّ
 * والمحذوف. تُحسب في القاعدة بالشرط نفسه؛ هذه الصيغة المرجعية للاختبار.
 */
export function countUnread(
  messages: Array<{ seq: number; senderId: string; hiddenAt: Date | null; deletedAt: Date | null }>,
  viewerId: string,
  lastReadSeq: number,
): number {
  return messages.filter(
    (m) => m.seq > lastReadSeq && m.senderId !== viewerId && !m.hiddenAt && !m.deletedAt,
  ).length;
}

/** مؤشّر القراءة لا يتراجع ولا يتجاوز آخر رسالة موجودة. */
export function nextReadSeq(current: number, requested: number, threadLastSeq: number): number {
  if (!Number.isInteger(requested) || requested < 0) return current;
  return Math.max(current, Math.min(requested, threadLastSeq));
}

// ───────────────────────────── العرض ─────────────────────────────

export type StoredMessage = {
  id: string;
  threadId: string;
  seq: number;
  senderId: string;
  senderKind: 'AMBASSADOR' | 'ADMIN' | 'OFFICIAL';
  body: string;
  replyToId: string | null;
  clientMessageId: string;
  pinnedAt: Date | null;
  hiddenAt: Date | null;
  hiddenReason: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  sender: { id: string; fullName: string; avatarUrl: string | null };
  replyTo?: StoredMessage | null;
};

export type MessageView = {
  id: string;
  seq: number;
  createdAt: string;
  body: string;
  mine: boolean;
  clientMessageId: string | null;
  sender: {
    kind: 'AMBASSADOR' | 'ADMIN' | 'OFFICIAL';
    name: string;
    avatarUrl: string | null;
    /** مرجع ثابت غير قابل للعكس — لتجميع رسائل الكاتب نفسه في الواجهة. */
    ref: string;
    /** للمسؤول فقط: معرّف الحساب (للتقييد والمتابعة). */
    userId?: string;
    /** للمسؤول فقط في الرسائل الرسمية: من كتبها فعلاً. */
    actualName?: string;
  };
  official: boolean;
  pinned: boolean;
  state: 'VISIBLE' | 'HIDDEN' | 'DELETED';
  /** للمسؤول فقط: سبب الإخفاء. */
  hiddenReason?: string | null;
  replyTo: { id: string; senderName: string; excerpt: string } | null;
};

const HIDDEN_PLACEHOLDER = 'أُخفيت هذه الرسالة من قِبل الإدارة';
const DELETED_PLACEHOLDER = 'حُذفت هذه الرسالة';

export function senderRef(senderId: string, kind: StoredMessage['senderKind']): string {
  if (kind === 'OFFICIAL') return 'official';
  return createHash('sha256').update(`amb-chat:${senderId}`).digest('hex').slice(0, 12);
}

/** الاسم كما يراه هذا المشاهد. */
function displayName(
  message: Pick<StoredMessage, 'senderKind' | 'sender'>,
  viewer: ChatViewer,
  scope: 'GROUP' | 'DIRECT',
): string {
  if (message.senderKind === 'OFFICIAL') return OFFICIAL_SENDER_NAME;
  // صندوق الإدارة موحّد: السفير يرى «إدارة إترا» لا اسم الموظف الذي ردّ.
  if (message.senderKind === 'ADMIN' && scope === 'DIRECT' && !viewer.isAdmin) {
    return ADMIN_TEAM_NAME;
  }
  return message.sender.fullName;
}

export function excerpt(text: string, max = 90): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const chars = [...flat];
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : flat;
}

/**
 * الرسالة كما تُرسل لمشاهد بعينه. **هذه نقطة حجب الهوية الوحيدة**: الرسائل
 * الرسمية وردود صندوق الإدارة لا تحمل للسفير معرّف المسؤول ولا اسمه ولا صورته،
 * والرسالة المخفية لا يصل نصّها إلا للمسؤول.
 */
export function toMessageView(
  message: StoredMessage,
  viewer: ChatViewer,
  scope: 'GROUP' | 'DIRECT',
): MessageView {
  const state: MessageView['state'] = message.deletedAt
    ? 'DELETED'
    : message.hiddenAt
      ? 'HIDDEN'
      : 'VISIBLE';
  const anonymousStaff =
    !viewer.isAdmin &&
    (message.senderKind === 'OFFICIAL' ||
      (message.senderKind === 'ADMIN' && scope === 'DIRECT'));
  const mine = message.senderId === viewer.id;
  const body =
    state === 'DELETED'
      ? DELETED_PLACEHOLDER
      : state === 'HIDDEN' && !viewer.isAdmin
        ? HIDDEN_PLACEHOLDER
        : message.body;
  const reply = message.replyTo ?? null;
  const replyHidden = reply ? Boolean(reply.deletedAt || (reply.hiddenAt && !viewer.isAdmin)) : false;
  return {
    id: message.id,
    seq: message.seq,
    createdAt: message.createdAt.toISOString(),
    body,
    mine,
    // مفتاح التكرار يخصّ كاتبه وحده: به يطابق العميل رسالته المعلّقة.
    clientMessageId: mine ? message.clientMessageId : null,
    sender: {
      kind: message.senderKind,
      name: displayName(message, viewer, scope),
      avatarUrl: anonymousStaff || message.senderKind === 'OFFICIAL' ? null : message.sender.avatarUrl,
      // الرسمية «official» للجميع، وردود صندوق الإدارة «staff» للسفير: مرجعان
      // ثابتان لا يُشتقّان من معرّف المسؤول.
      ref:
        anonymousStaff && message.senderKind !== 'OFFICIAL'
          ? 'staff'
          : senderRef(message.senderId, message.senderKind),
      ...(viewer.isAdmin
        ? {
            userId: message.senderId,
            ...(message.senderKind === 'OFFICIAL' ? { actualName: message.sender.fullName } : {}),
          }
        : {}),
    },
    official: message.senderKind === 'OFFICIAL',
    pinned: Boolean(message.pinnedAt) && state === 'VISIBLE',
    state,
    ...(viewer.isAdmin ? { hiddenReason: message.hiddenReason } : {}),
    replyTo: reply
      ? {
          id: reply.id,
          senderName: displayName(reply, viewer, scope),
          excerpt: replyHidden ? 'رسالة غير متاحة' : excerpt(reply.body),
        }
      : null,
  };
}

/** مدد التقييد المسموحة بالدقائق: من ربع ساعة إلى ٣٠ يوماً. */
export const MUTE_MIN_MINUTES = 15;
export const MUTE_MAX_MINUTES = 30 * 24 * 60;

export function muteUntil(minutes: number, now: Date = new Date()): Date {
  const bounded = Math.min(MUTE_MAX_MINUTES, Math.max(MUTE_MIN_MINUTES, Math.floor(minutes)));
  return new Date(now.getTime() + bounded * 60_000);
}
