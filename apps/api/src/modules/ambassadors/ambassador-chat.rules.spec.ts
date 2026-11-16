import { describe, expect, it } from 'vitest';
import {
  ADMIN_TEAM_NAME,
  MESSAGE_MAX_LENGTH,
  MUTE_MAX_MINUTES,
  MUTE_MIN_MINUTES,
  OFFICIAL_SENDER_NAME,
  RATE_WINDOW_LIMIT,
  canAccessDirect,
  canAccessGroup,
  canDeleteOwn,
  countUnread,
  findUnsafeLink,
  isMuted,
  muteUntil,
  nextReadSeq,
  rateDecision,
  resolveSenderKind,
  sanitizeBody,
  toMessageView,
  validateBody,
  type StoredMessage,
} from './ambassador-chat.rules';
import { membershipState } from './ambassador-membership';

const ADMIN = { id: 'admin-1', isAdmin: true };
const SARA = { id: 'sara', isAdmin: false };
const KHALID = { id: 'khalid', isAdmin: false };

function message(overrides: Partial<StoredMessage> = {}): StoredMessage {
  return {
    id: 'm1',
    threadId: 't1',
    seq: 1,
    senderId: 'sara',
    senderKind: 'AMBASSADOR',
    body: 'مرحباً بالجميع',
    replyToId: null,
    clientMessageId: 'client-key-1',
    pinnedAt: null,
    hiddenAt: null,
    hiddenReason: null,
    deletedAt: null,
    createdAt: new Date('2026-11-16T10:00:00Z'),
    sender: { id: 'sara', fullName: 'سارة المطيري', avatarUrl: 'https://cdn.test/sara.png' },
    replyTo: null,
    ...overrides,
  };
}

describe('صلاحيات محادثات السفراء', () => {
  it('المجموعة للسفير النشط والمسؤول فقط', () => {
    expect(canAccessGroup(SARA, 'ACTIVE')).toBe(true);
    expect(canAccessGroup(ADMIN, 'NONE')).toBe(true);
    // الموقوف لا يقرأ ولا يكتب في المجموعة.
    expect(canAccessGroup(SARA, 'SUSPENDED')).toBe(false);
    // المستخدم العادي بلا ملف سفير.
    expect(canAccessGroup(SARA, 'NONE')).toBe(false);
  });

  it('المحادثة الخاصة لصاحبها والمسؤول، ولا يصلها سفير آخر', () => {
    expect(canAccessDirect(SARA, 'ACTIVE', 'sara')).toBe(true);
    expect(canAccessDirect(KHALID, 'ACTIVE', 'sara')).toBe(false);
    expect(canAccessDirect(ADMIN, 'NONE', 'sara')).toBe(true);
    // الموقوف يحتفظ بقناته مع الإدارة.
    expect(canAccessDirect(SARA, 'SUSPENDED', 'sara')).toBe(true);
    // من لا عضوية له لا يصل ولو طابق المعرّف.
    expect(canAccessDirect(SARA, 'NONE', 'sara')).toBe(false);
  });

  it('حالة العضوية: نشط، موقوف، بلا عضوية', () => {
    const active = { status: 'ACTIVE', deletedAt: null };
    expect(membershipState({ isActive: true, deletedAt: null, user: active })).toBe('ACTIVE');
    expect(membershipState({ isActive: false, deletedAt: null, user: active })).toBe('SUSPENDED');
    expect(membershipState({ isActive: true, deletedAt: new Date(), user: active })).toBe('NONE');
    // حساب موقوف أو محذوف يُسقط العضوية ولو كان الملف نشطاً.
    expect(
      membershipState({ isActive: true, deletedAt: null, user: { status: 'SUSPENDED', deletedAt: null } }),
    ).toBe('NONE');
    expect(membershipState(null)).toBe('NONE');
  });

  it('الحذف لكاتب الرسالة فقط — المسؤول يُخفي بمسار مسجَّل', () => {
    expect(canDeleteOwn(SARA, { senderId: 'sara' })).toBe(true);
    expect(canDeleteOwn(KHALID, { senderId: 'sara' })).toBe(false);
    expect(canDeleteOwn(ADMIN, { senderId: 'sara' })).toBe(false);
  });

  it('الرسالة الرسمية للمسؤول وحده — طلب السفير لها يُتجاهل', () => {
    expect(resolveSenderKind(SARA, true)).toBe('AMBASSADOR');
    expect(resolveSenderKind(SARA, false)).toBe('AMBASSADOR');
    expect(resolveSenderKind(ADMIN, true)).toBe('OFFICIAL');
    expect(resolveSenderKind(ADMIN, undefined)).toBe('ADMIN');
  });
});

describe('التقييد', () => {
  const now = new Date('2026-11-16T10:00:00Z');
  it('ينتهي تلقائياً بانقضاء وقته', () => {
    expect(isMuted(new Date('2026-11-16T10:00:01Z'), now)).toBe(true);
    expect(isMuted(new Date('2026-11-16T09:59:59Z'), now)).toBe(false);
    expect(isMuted(null, now)).toBe(false);
  });
  it('المدة محصورة بين ربع ساعة و٣٠ يوماً', () => {
    expect(muteUntil(1, now).getTime() - now.getTime()).toBe(MUTE_MIN_MINUTES * 60_000);
    expect(muteUntil(10 ** 9, now).getTime() - now.getTime()).toBe(MUTE_MAX_MINUTES * 60_000);
    expect(muteUntil(60, now).getTime() - now.getTime()).toBe(60 * 60_000);
  });
});

describe('نصّ الرسالة', () => {
  it('يُزال منه محارف التحكّم وقلب الاتجاه وتُضغط الأسطر الفارغة', () => {
    expect(sanitizeBody('  أهلاً\u0000\u0007 بكم  ')).toBe('أهلاً بكم');
    // U+202E يقلب اتجاه النص لتزوير شكل رابط أو اسم ملف.
    expect(sanitizeBody('safe‮gnp.exe')).toBe('safegnp.exe');
    expect(sanitizeBody('أ\n\n\n\n\n\nب')).toBe('أ\n\n\nب');
    expect(sanitizeBody('سطر\r\nثانٍ')).toBe('سطر\nثانٍ');
  });

  it('HTML يبقى نصاً خاماً (لا يُفسَّر): يُحفظ كما كُتب ويُعرض مهرَّباً', () => {
    const raw = '<img src=x onerror=alert(1)><script>alert(1)</script>';
    expect(sanitizeBody(raw)).toBe(raw);
    expect(validateBody(sanitizeBody(raw), { isAdmin: false })).toBeNull();
  });

  it('يرفض الفارغ والطويل', () => {
    expect(validateBody(sanitizeBody('   \n  '), { isAdmin: false })).toBe('EMPTY');
    expect(validateBody('أ'.repeat(MESSAGE_MAX_LENGTH), { isAdmin: false })).toBeNull();
    expect(validateBody('أ'.repeat(MESSAGE_MAX_LENGTH + 1), { isAdmin: false })).toBe('TOO_LONG');
    expect(validateBody('أ'.repeat(MESSAGE_MAX_LENGTH + 1), { isAdmin: true })).toBe('TOO_LONG');
  });

  it('يقبل الروابط الواضحة ويرفض أشكال التصيّد', () => {
    expect(findUnsafeLink('شاهدوا https://etra.sa/bootcamps/web')).toBeNull();
    expect(findUnsafeLink('www.etra.sa وأيضاً http://example.com/a?b=1')).toBeNull();
    expect(findUnsafeLink('javascript:alert(1)')).not.toBeNull();
    expect(findUnsafeLink('data:text/html,<script>')).not.toBeNull();
    // بيانات دخول داخل الرابط تخفي النطاق الحقيقي.
    expect(findUnsafeLink('https://etra.sa@evil.example/login')).not.toBeNull();
    expect(findUnsafeLink('http://192.168.1.10/reset')).not.toBeNull();
    // Punycode يقلّد حروفاً لاتينية.
    expect(findUnsafeLink('https://xn--etr-5cd.sa/pay')).not.toBeNull();
    expect(validateBody('https://etra.sa@evil.example', { isAdmin: false })).toBe('UNSAFE_LINK');
    // المسؤول معفى من فحص الروابط (روابط داخلية وبيئات اختبار).
    expect(validateBody('http://10.0.0.5/staging', { isAdmin: true })).toBeNull();
  });
});

describe('الحماية من الإغراق', () => {
  const now = new Date('2026-11-16T10:00:00Z');
  const ago = (ms: number) => new Date(now.getTime() - ms);

  it('يسمح بالإيقاع الطبيعي', () => {
    expect(rateDecision([{ body: 'أهلاً', createdAt: ago(5_000) }], 'كيف الحال؟', now)).toBe('OK');
  });
  it('يرفض الرشقة السريعة', () => {
    const burst = Array.from({ length: RATE_WINDOW_LIMIT }, (_, i) => ({
      body: `رسالة ${i}`,
      createdAt: ago(1_000 * (i + 1)),
    }));
    expect(rateDecision(burst, 'رسالة جديدة', now)).toBe('TOO_FAST');
  });
  it('يرفض تكرار النص نفسه خلال دقيقة ولو اختلفت المسافات والحالة', () => {
    expect(rateDecision([{ body: 'اشترك الآن  HERE', createdAt: ago(30_000) }], 'اشترك الآن here', now)).toBe(
      'DUPLICATE',
    );
    expect(rateDecision([{ body: 'اشترك الآن', createdAt: ago(61_000) }], 'اشترك الآن', now)).toBe('OK');
  });
});

describe('غير المقروء', () => {
  const rows = [
    { seq: 1, senderId: 'khalid', hiddenAt: null, deletedAt: null },
    { seq: 2, senderId: 'sara', hiddenAt: null, deletedAt: null },
    { seq: 3, senderId: 'khalid', hiddenAt: new Date(), deletedAt: null },
    { seq: 4, senderId: 'khalid', hiddenAt: null, deletedAt: new Date() },
    { seq: 5, senderId: 'admin-1', hiddenAt: null, deletedAt: null },
  ];
  it('يعدّ رسائل الآخرين الظاهرة بعد آخر مقروء فقط', () => {
    expect(countUnread(rows, 'sara', 0)).toBe(2);
    expect(countUnread(rows, 'sara', 1)).toBe(1);
    expect(countUnread(rows, 'sara', 5)).toBe(0);
    // رسائل المستخدم نفسه لا تُحسب عليه.
    expect(countUnread(rows, 'khalid', 0)).toBe(2);
  });
  it('مؤشّر القراءة لا يتراجع ولا يتجاوز آخر رسالة', () => {
    expect(nextReadSeq(3, 5, 10)).toBe(5);
    expect(nextReadSeq(5, 3, 10)).toBe(5);
    expect(nextReadSeq(3, 999, 10)).toBe(10);
    expect(nextReadSeq(3, -1, 10)).toBe(3);
    expect(nextReadSeq(3, 4.5, 10)).toBe(3);
  });
});

describe('عرض الرسالة وحجب الهوية', () => {
  const official = message({
    senderId: 'admin-1',
    senderKind: 'OFFICIAL',
    body: 'إعلان مهم لكل السفراء',
    sender: { id: 'admin-1', fullName: 'أحمد المشرف', avatarUrl: 'https://cdn.test/admin.png' },
  });

  it('الرسالة الرسمية تصل السفير باسم إترا بلا أي أثر لهوية المسؤول', () => {
    const view = toMessageView(official, SARA, 'GROUP');
    expect(view.sender.name).toBe(OFFICIAL_SENDER_NAME);
    expect(view.sender.avatarUrl).toBeNull();
    expect(view.official).toBe(true);
    expect(view.mine).toBe(false);
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain('admin-1');
    expect(serialized).not.toContain('أحمد المشرف');
    expect(serialized).not.toContain('client-key-1');
    expect(view.sender).not.toHaveProperty('userId');
    expect(view.sender).not.toHaveProperty('actualName');
  });

  it('المسؤول يرى من كتب الرسالة الرسمية فعلاً', () => {
    const view = toMessageView(official, ADMIN, 'GROUP');
    expect(view.sender.name).toBe(OFFICIAL_SENDER_NAME);
    expect(view.sender.actualName).toBe('أحمد المشرف');
    expect(view.sender.userId).toBe('admin-1');
    expect(view.mine).toBe(true);
  });

  it('ردّ المسؤول في الخاص يظهر للسفير باسم «إدارة إترا» لا باسم الموظف', () => {
    const reply = message({
      senderId: 'admin-1',
      senderKind: 'ADMIN',
      sender: { id: 'admin-1', fullName: 'أحمد المشرف', avatarUrl: 'https://cdn.test/admin.png' },
    });
    const forOwner = toMessageView(reply, SARA, 'DIRECT');
    expect(forOwner.sender.name).toBe(ADMIN_TEAM_NAME);
    expect(JSON.stringify(forOwner)).not.toContain('أحمد المشرف');
    expect(JSON.stringify(forOwner)).not.toContain('admin-1');
    // في المجموعة يظهر المسؤول باسمه (اختار الإرسال بحسابه).
    expect(toMessageView(reply, SARA, 'GROUP').sender.name).toBe('أحمد المشرف');
    // والمسؤول الآخر يرى اسم زميله في الصندوق الموحّد.
    expect(toMessageView(reply, { id: 'admin-2', isAdmin: true }, 'DIRECT').sender.name).toBe('أحمد المشرف');
  });

  it('معرّف حساب السفير لا يُرسل لسفير آخر، ومفتاح التكرار لكاتبه فقط', () => {
    const forPeer = toMessageView(message(), KHALID, 'GROUP');
    expect(forPeer.sender).not.toHaveProperty('userId');
    expect(forPeer.clientMessageId).toBeNull();
    expect(forPeer.mine).toBe(false);
    const forAuthor = toMessageView(message(), SARA, 'GROUP');
    expect(forAuthor.mine).toBe(true);
    expect(forAuthor.clientMessageId).toBe('client-key-1');
    // المرجع ثابت لنفس الكاتب ومختلف بين كاتبين.
    expect(forPeer.sender.ref).toBe(forAuthor.sender.ref);
    expect(toMessageView(message({ senderId: 'khalid' }), SARA, 'GROUP').sender.ref).not.toBe(forPeer.sender.ref);
  });

  it('الرسالة المخفية: نصّها للمسؤول فقط، والسفير يرى بديلاً', () => {
    const hidden = message({ hiddenAt: new Date(), hiddenReason: 'إعلان مخالف', pinnedAt: new Date() });
    const forPeer = toMessageView(hidden, KHALID, 'GROUP');
    expect(forPeer.state).toBe('HIDDEN');
    expect(forPeer.body).not.toContain('مرحباً بالجميع');
    expect(forPeer).not.toHaveProperty('hiddenReason');
    expect(forPeer.pinned).toBe(false);
    const forAdmin = toMessageView(hidden, ADMIN, 'GROUP');
    expect(forAdmin.body).toBe('مرحباً بالجميع');
    expect(forAdmin.hiddenReason).toBe('إعلان مخالف');
  });

  it('الرسالة المحذوفة لا يظهر نصّها لأحد، والرد عليها لا يسرّب مقتطفها', () => {
    const deleted = message({ deletedAt: new Date() });
    expect(toMessageView(deleted, ADMIN, 'GROUP').body).not.toContain('مرحباً');
    const reply = message({ id: 'm2', seq: 2, senderId: 'khalid', replyToId: 'm1', replyTo: deleted });
    expect(toMessageView(reply, SARA, 'GROUP').replyTo?.excerpt).toBe('رسالة غير متاحة');
    const replyToHidden = message({
      id: 'm3',
      seq: 3,
      replyToId: 'm1',
      replyTo: message({ hiddenAt: new Date() }),
    });
    expect(toMessageView(replyToHidden, KHALID, 'GROUP').replyTo?.excerpt).toBe('رسالة غير متاحة');
    expect(toMessageView(replyToHidden, ADMIN, 'GROUP').replyTo?.excerpt).toBe('مرحباً بالجميع');
  });
});
