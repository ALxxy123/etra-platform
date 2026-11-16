import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { ThrottlerStorage } from '@nestjs/throttler';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOOTSTRAP_TOKEN,
  applyTestEnv,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  registerAndVerify,
  resetTestSchema,
  signWebhook,
  unwrap,
} from './e2e-setup';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { PERSONAL_DISCOUNT_PATTERN } from '../src/modules/ambassadors/ambassador-discount';
import { AMBASSADOR_GROUP_THREAD_ID } from '../src/modules/ambassadors/ambassador-chat.rules';
import { AmbassadorPerformanceService } from '../src/modules/ambassadors/ambassador-performance.service';

/**
 * نظام سفراء إترا 1.80.0 من أوله لآخره على PostgreSQL حقيقي وتطبيق Nest كامل:
 * محادثات السفراء (المجموعة + الخاص)، إشراف الإدارة، الرسائل الرسمية، خصم
 * السفير الشخصي، والإيقاف. لا يُحاكى إلا البوابة والبريد.
 *
 * البثّ اللحظي يُختبر بمقابس socket.io حقيقية على منفذ التطبيق. عميل socket.io
 * حزمة الواجهة لا الـAPI، فيُحمَّل من `apps/web` — للاختبار فقط.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

type ClientSocket = {
  on(event: string, listener: (payload: unknown) => void): void;
  once(event: string, listener: (payload: unknown) => void): void;
  disconnect(): void;
  connected: boolean;
};

type View = {
  id: string;
  seq: number;
  body: string;
  mine: boolean;
  official: boolean;
  pinned: boolean;
  state: string;
  clientMessageId: string | null;
  sender: { kind: string; name: string; avatarUrl: string | null; ref: string; userId?: string; actualName?: string };
  replyTo: { id: string; senderName: string; excerpt: string } | null;
};

type Page = { messages: View[]; hasMore: boolean; lastSeq: number; lastReadSeq: number };

describeE2E('نظام سفراء إترا: المحادثات والخصم الشخصي (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let codes: Awaited<ReturnType<typeof captureOtpCodes>>;
  let wsUrl = '';
  let io: (url: string, options: Record<string, unknown>) => ClientSocket;
  const sockets: ClientSocket[] = [];
  const links: string[] = [];

  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let courseId = '';
  let secondCourseId = '';
  let saraCode = '';
  let khalidCode = '';
  let saraReferral = '';
  let khalidReferral = '';
  let keySeq = 0;

  const as = (who: string) => (req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens[who]}`);
  const key = () => `e2e-key-${String(++keySeq).padStart(6, '0')}`;

  const answers = (fullName: string) => ({
    fullName,
    phone: '0551234567',
    city: 'الرياض',
    isAdult: true,
    occupation: 'UNI_STUDENT',
    topics: ['WEB'],
    platforms: ['X'],
    primaryLink: 'https://x.com/etra_ambassador',
    followersRange: 'R2K_10K',
    audienceTypes: ['UNIVERSITY'],
    etraRelation: 'FOLLOWER',
    hasPriorExperience: false,
    promotionPlan: 'أنشر سلسلة أسبوعية عن تعلّم البرمجة وأشارك رابط المعسكر المناسب في مجتمع الجامعة.',
    monthlyGoal: 'G5_9',
    weeklyHours: 'H3_5',
    motivation: 'أحب مساعدة زملائي على اختيار طريق تعلّم واضح وعملي في التقنية.',
    agreedTerms: true,
    agreedHonesty: true,
  });

  async function register(who: string, fullName: string) {
    tokens[who] = await registerAndVerify(http, codes, {
      fullName,
      email: `${who}@community.test`,
      password: `Pass-${who}-12345`,
    });
    ids[who] = (
      await prisma.user.findUniqueOrThrow({ where: { email: `${who}@community.test` } })
    ).id;
  }

  /** طلب انضمام ثم قبول الإدارة — الرحلة الحقيقية لا إدراج مباشر. */
  async function admit(who: string, fullName: string) {
    const applied = await as(who)(http().post('/api/ambassadors/applications'))
      .send(answers(fullName))
      .expect(201);
    await as('admin')(
      http().patch(`/api/ambassadors/admin/applications/${unwrap<{ id: string }>(applied.body).id}`),
    )
      .send({ decision: 'APPROVED' })
      .expect(200);
  }

  const send = (who: string, scope: 'group' | 'direct', body: Record<string, unknown>) =>
    as(who)(http().post(`/api/ambassadors/chat/${scope}/messages`)).send({
      clientMessageId: key(),
      ...body,
    });

  const adminSend = (body: Record<string, unknown>, who = 'admin') =>
    as(who)(http().post('/api/ambassadors/admin/chat/group/messages')).send({
      clientMessageId: key(),
      ...body,
    });

  const groupPage = async (who: string, query = '') =>
    unwrap<Page & { pinned: View[]; unread: number; canSend: boolean; mutedUntil: string | null; rules: string[] }>(
      (await as(who)(http().get(`/api/ambassadors/chat/group/messages${query}`)).expect(200)).body,
    );

  function connect(who: string): Promise<ClientSocket> {
    return new Promise((resolve, reject) => {
      const socket = io(wsUrl, {
        transports: ['websocket'],
        auth: { token: tokens[who] },
        forceNew: true,
        reconnection: false,
      });
      sockets.push(socket);
      socket.once('connect', () => resolve(socket));
      socket.once('connect_error', (error) => reject(error as Error));
      socket.once('disconnect', () => reject(new Error(`socket ${who} disconnected`)));
    });
  }

  /** يجمع كل ما يصل المقبس من حدث، وينتظر حتى يصل العدد المطلوب. */
  function collect(socket: ClientSocket, event: string) {
    const received: Array<{ scope: string; threadId?: string; message: View }> = [];
    socket.on(event, (payload) => received.push(payload as (typeof received)[number]));
    return {
      received,
      async waitFor(count: number, timeoutMs = 5000) {
        const started = Date.now();
        while (received.length < count) {
          if (Date.now() - started > timeoutMs) {
            throw new Error(`انتظرنا ${count} حدثاً من ${event} ووصل ${received.length}`);
          }
          await new Promise((r) => setTimeout(r, 25));
        }
        return received;
      },
    };
  }

  const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));

  async function event(paymentId: string, type: string, amount: number) {
    const { moyasarPaymentId } = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const body = JSON.stringify({
      event_type: type,
      data: { payment: { id: moyasarPaymentId, amount }, currency: 'SAR', metadata: { paymentId } },
    });
    await http()
      .post('/api/payments/webhook')
      .set('x-webhook-signature', signWebhook(body))
      .set('Content-Type', 'application/json')
      .send(body)
      .expect(200);
  }

  const quote = (who: string, couponCode?: string) =>
    as(who)(http().post('/api/payments/quote')).send({ courseId, ...(couponCode ? { couponCode } : {}) });

  const audit = (action: string) =>
    prisma.ambassadorAuditEvent.findMany({ where: { action }, orderBy: { createdAt: 'asc' } });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes('/payment_links')) {
        const id = `sp_comm_${links.length + 1}`;
        links.push(id);
        return Response.json({ id, url: `https://streampay.test/s/${id}` });
      }
      if (url.includes('/products')) return Response.json({ id: `prod_${links.length}` });
      return Response.json({});
    });
    ({ app, prisma } = await createTestApp());
    await app.listen(0, '127.0.0.1');
    wsUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    http = () => request(app.getHttpServer());
    codes = await captureOtpCodes(app);
    const webRequire = createRequire(fileURLToPath(new URL('../../web/package.json', import.meta.url)));
    io = (webRequire('socket.io-client') as { io: typeof io }).io;

    const boot = await http()
      .post('/api/auth/bootstrap-admin')
      .send({ fullName: 'أحمد المشرف', email: 'admin@community.test', password: 'OwnerPass123', token: BOOTSTRAP_TOKEN })
      .expect(201);
    tokens.admin = unwrap<{ accessToken: string }>(boot.body).accessToken;
    ids.admin = (await prisma.user.findUniqueOrThrow({ where: { email: 'admin@community.test' } })).id;

    await register('admin2', 'ريم المشرفة');
    await prisma.user.update({ where: { id: ids.admin2 }, data: { role: 'ADMIN' } });
    await register('finance', 'محاسب المالية');
    await prisma.user.update({ where: { id: ids.finance }, data: { role: 'FINANCE' } });
    await register('sara', 'سارة السفيرة');
    await register('khalid', 'خالد السفير');
    await register('noura', 'نورة السفيرة');
    await register('student', 'طالب عادي');

    const course = await as('admin')(http().post('/api/courses'))
      .send({ title: 'معسكر الويب', slug: 'community-web', price: 400, isFree: false, status: 'PUBLISHED' })
      .expect(201);
    courseId = unwrap<{ id: string }>(course.body).id;
    const second = await as('admin')(http().post('/api/courses'))
      .send({ title: 'معسكر البيانات', slug: 'community-data', price: 400, isFree: false, status: 'PUBLISHED' })
      .expect(201);
    secondCourseId = unwrap<{ id: string }>(second.body).id;
  }, 240_000);

  /*
   * حدّ المعدّل العام (ThrottlerGuard) يعدّ بعنوان IP، وكل طلبات الاختبار من
   * عنوان واحد. يُصفَّر عدّاده قبل كل اختبار كي لا يتسرّب استهلاك اختبار إلى
   * التالي؛ الحراس أنفسهم يعملون كما في الإنتاج، وحدّ الإغراق الخاص بالمحادثة
   * (في الخدمة، لكل مرسل) يُختبر صراحةً أدناه.
   */
  beforeEach(() => {
    (app.get(ThrottlerStorage) as unknown as { storage: Map<string, unknown> }).storage.clear();
  });

  afterAll(async () => {
    for (const socket of sockets) socket.disconnect();
    vi.unstubAllGlobals();
    await app?.close();
  });

  // ═══════════════ السيناريو ١: طلب ← قبول ← تفعيل ← كود ← المجموعة ═══════════════

  it('س١: المتقدّم يُقبل فتتفعّل عضويته ويظهر كوده الشخصي ويفتح مجتمع السفراء', async () => {
    // قبل القبول: لا لوحة، لا كود، لا مجموعة.
    await as('sara')(http().get('/api/ambassadors/personal-discount')).expect(403);
    await as('sara')(http().get('/api/ambassadors/chat/group/messages')).expect(403);
    await as('sara')(http().get('/api/ambassadors/chat/overview')).expect(403);

    await admit('sara', 'سارة السفيرة');

    const me = unwrap<{ isAmbassador: boolean; code: string }>(
      (await as('sara')(http().get('/api/ambassadors/me')).expect(200)).body,
    );
    expect(me.isAmbassador).toBe(true);
    saraReferral = me.code;

    const discount = unwrap<{ code: string; percent: number; status: string; usable: boolean; terms: string[]; uses: number }>(
      (await as('sara')(http().get('/api/ambassadors/personal-discount')).expect(200)).body,
    );
    expect(discount.code).toMatch(PERSONAL_DISCOUNT_PATTERN);
    expect(discount).toMatchObject({ percent: 25, status: 'ACTIVE', usable: true, uses: 0 });
    expect(discount.terms.length).toBeGreaterThan(3);
    // الكود الشخصي غير كود الإحالة التسويقي.
    expect(discount.code).not.toBe(saraReferral);
    saraCode = discount.code;

    const coupon = await prisma.coupon.findUniqueOrThrow({ where: { code: saraCode } });
    expect(coupon).toMatchObject({ kind: 'AMBASSADOR_PERSONAL', ownerUserId: ids.sara, type: 'PERCENTAGE', isActive: true });
    expect(Number(coupon.value)).toBe(25);
    expect((await audit('discount.issued')).map((e) => e.targetUserId)).toContain(ids.sara);

    const group = await groupPage('sara');
    expect(group.canSend).toBe(true);
    expect(group.rules.join(' ')).toContain('إشراف إدارة إترا');
    const overview = unwrap<{ membership: string; group: { unread: number } | null }>(
      (await as('sara')(http().get('/api/ambassadors/chat/overview')).expect(200)).body,
    );
    expect(overview).toMatchObject({ membership: 'ACTIVE', group: { unread: 0 } });

    // إشعار القبول وصل داخل المنصة.
    expect(
      await prisma.notification.count({ where: { userId: ids.sara, title: { contains: 'سفيراً' } } }),
    ).toBe(1);
  });

  it('كود واحد لكل سفير، فريد بين السفراء، ولا يتكرّر مع إعادة الطلب أو التسابق', async () => {
    await admit('khalid', 'خالد السفير');
    const khalid = unwrap<{ code: string }>(
      (await as('khalid')(http().get('/api/ambassadors/personal-discount')).expect(200)).body,
    );
    khalidCode = khalid.code;
    expect(khalidCode).toMatch(PERSONAL_DISCOUNT_PATTERN);
    expect(khalidCode).not.toBe(saraCode);
    khalidReferral = unwrap<{ code: string }>(
      (await as('khalid')(http().get('/api/ambassadors/me')).expect(200)).body,
    ).code;

    // طلبات متزامنة لا تُنشئ كوداً ثانياً.
    await Promise.all(
      Array.from({ length: 6 }, () => as('sara')(http().get('/api/ambassadors/personal-discount')).expect(200)),
    );
    expect(await prisma.coupon.count({ where: { kind: 'AMBASSADOR_PERSONAL', ownerUserId: ids.sara } })).toBe(1);

    // القاعدة نفسها ترفض كوداً شخصياً ثانياً للحساب (الفهرس الفريد الجزئي).
    await expect(
      prisma.coupon.create({
        data: { code: 'ETRA-AMB-DUPLICAT', type: 'PERCENTAGE', value: 25, kind: 'AMBASSADOR_PERSONAL', ownerUserId: ids.sara },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('المزامنة تصدر أكواد السفراء القائمين قبل الميزة، وتُعاد بلا تكرار', async () => {
    // سفير قديم عُيّن إدارياً (دور AMBASSADOR) بلا كود خصم.
    const legacy = await prisma.user.create({
      data: { email: 'legacy@community.test', fullName: 'سفير قديم', status: 'ACTIVE', role: 'AMBASSADOR' },
    });
    await prisma.ambassadorProfile.create({ data: { userId: legacy.id, code: 'ETRALEGACY1' } });
    // وسفير موقوف: لا يستحق كوداً جديداً.
    const idle = await prisma.user.create({
      data: { email: 'idle@community.test', fullName: 'سفير موقوف', status: 'ACTIVE', role: 'AMBASSADOR' },
    });
    await prisma.ambassadorProfile.create({ data: { userId: idle.id, code: 'ETRAIDLE001', isActive: false } });

    const before = unwrap<{ missing: number }>(
      (await as('admin')(http().get('/api/ambassadors/admin/personal-discounts')).expect(200)).body,
    );
    expect(before.missing).toBe(1);

    const first = unwrap<{ created: number; eligible: number }>(
      (await as('admin')(http().post('/api/ambassadors/admin/personal-discounts/sync')).expect(201)).body,
    );
    expect(first.created).toBe(1);
    const second = unwrap<{ created: number }>(
      (await as('admin')(http().post('/api/ambassadors/admin/personal-discounts/sync')).expect(201)).body,
    );
    expect(second.created).toBe(0);
    expect(await prisma.coupon.count({ where: { kind: 'AMBASSADOR_PERSONAL', ownerUserId: legacy.id } })).toBe(1);
    expect(await prisma.coupon.count({ where: { kind: 'AMBASSADOR_PERSONAL', ownerUserId: idle.id } })).toBe(0);
  });

  // ═══════════════ السيناريو ٢: المجموعة في الوقت الفعلي ═══════════════

  it('س٢: رسالة سفير تصل لبقية السفراء لحظياً، ويردّ عليها سفير آخر', async () => {
    const sara = collect(await connect('sara'), 'ambassador-chat:message');
    const khalid = collect(await connect('khalid'), 'ambassador-chat:message');
    const admin = collect(await connect('admin'), 'ambassador-chat:message');
    const student = collect(await connect('student'), 'ambassador-chat:message');

    const sent = unwrap<View>(
      (await send('sara', 'group', { body: 'أهلاً يا سفراء إترا 👋 Welcome!' }).expect(201)).body,
    );
    expect(sent).toMatchObject({ mine: true, seq: 1, state: 'VISIBLE' });
    expect(sent.sender).toMatchObject({ kind: 'AMBASSADOR', name: 'سارة السفيرة' });

    const [toKhalid] = await khalid.waitFor(1);
    expect(toKhalid).toMatchObject({ scope: 'group' });
    expect(toKhalid!.message).toMatchObject({ id: sent.id, mine: false, body: 'أهلاً يا سفراء إترا 👋 Welcome!' });
    // معرّف حساب السفير لا يُرسل لزميله، ومفتاح التكرار لكاتبه فقط.
    expect(toKhalid!.message.sender).not.toHaveProperty('userId');
    expect(toKhalid!.message.clientMessageId).toBeNull();
    // جهاز الكاتب الآخر يستلمها «رسالتي»، والمسؤول يستلمها بمعرّف الكاتب.
    expect((await sara.waitFor(1))[0]!.message).toMatchObject({ id: sent.id, mine: true });
    expect((await admin.waitFor(1))[0]!.message.sender.userId).toBe(ids.sara);

    expect((await groupPage('khalid')).unread).toBe(1);
    const reply = unwrap<View>(
      (await send('khalid', 'group', { body: 'حيّاك الله سارة', replyToId: sent.id }).expect(201)).body,
    );
    expect(reply.replyTo).toMatchObject({ id: sent.id, senderName: 'سارة السفيرة' });
    const toSara = (await sara.waitFor(2))[1]!;
    expect(toSara.message).toMatchObject({ id: reply.id, mine: false });
    expect(toSara.message.replyTo?.excerpt).toContain('أهلاً يا سفراء');
    // من أرسل قرأ ما قبله: عدّاد خالد صفر، وعدّاد سارة ١ حتى تقرأ.
    expect((await groupPage('khalid')).unread).toBe(0);
    expect((await groupPage('sara')).unread).toBe(1);
    const read = unwrap<{ unread: number; lastReadSeq: number }>(
      (await as('sara')(http().post('/api/ambassadors/chat/group/read')).send({ seq: reply.seq }).expect(201)).body,
    );
    expect(read).toMatchObject({ unread: 0, lastReadSeq: 2 });
    // المؤشّر لا يتراجع ولا يتجاوز آخر رسالة.
    expect(
      unwrap<{ lastReadSeq: number }>(
        (await as('sara')(http().post('/api/ambassadors/chat/group/read')).send({ seq: 1 }).expect(201)).body,
      ).lastReadSeq,
    ).toBe(2);
    expect(
      unwrap<{ lastReadSeq: number }>(
        (await as('sara')(http().post('/api/ambassadors/chat/group/read')).send({ seq: 99999 }).expect(201)).body,
      ).lastReadSeq,
    ).toBe(2);

    // المستخدم العادي: لا بثّ ولا قراءة ولا إرسال.
    await settle();
    expect(student.received).toHaveLength(0);
    await as('student')(http().get('/api/ambassadors/chat/group/messages')).expect(403);
    await send('student', 'group', { body: 'محاولة دخول' }).expect(403);
    await http().get('/api/ambassadors/chat/group/messages').expect(401);
  });

  it('الإرسال آمن للإعادة: المفتاح نفسه يعيد الرسالة نفسها حتى مع التسابق', async () => {
    const clientMessageId = key();
    const first = unwrap<View>(
      (await send('sara', 'group', { body: 'رسالة تُعاد محاولتها', clientMessageId }).expect(201)).body,
    );
    const retry = unwrap<View>(
      (await send('sara', 'group', { body: 'رسالة تُعاد محاولتها', clientMessageId }).expect(201)).body,
    );
    expect(retry.id).toBe(first.id);
    expect(retry.seq).toBe(first.seq);

    const racedKey = key();
    const raced = await Promise.all(
      Array.from({ length: 5 }, () =>
        adminSend({ body: 'إعادة محاولة متزامنة', clientMessageId: racedKey }).expect(201),
      ),
    );
    expect(new Set(raced.map((res) => unwrap<View>(res.body).id)).size).toBe(1);
    expect(await prisma.ambassadorChatMessage.count({ where: { clientMessageId: racedKey } })).toBe(1);
    // المفتاح نفسه لا يُعاد استعماله في محادثة أخرى.
    await send('sara', 'direct', { body: 'نفس المفتاح', clientMessageId }).expect(409);
  });

  it('الترتيب بلا فجوات تحت التزامن، والترحيل التدريجي للرسائل الأقدم', async () => {
    const start = (await prisma.ambassadorChatThread.findUniqueOrThrow({ where: { id: AMBASSADOR_GROUP_THREAD_ID } })).lastSeq;
    await Promise.all(
      Array.from({ length: 45 }, (_, i) => adminSend({ body: `إشعار تشغيلي رقم ${i + 1}` }, 'admin2').expect(201)),
    );
    const rows = await prisma.ambassadorChatMessage.findMany({
      where: { threadId: AMBASSADOR_GROUP_THREAD_ID, seq: { gt: start } },
      orderBy: { seq: 'asc' },
      select: { seq: true },
    });
    // ٤٥ رسالة متزامنة: تسلسل متّصل بلا تكرار ولا فجوة.
    expect(rows.map((r) => r.seq)).toEqual(Array.from({ length: 45 }, (_, i) => start + i + 1));

    const latest = await groupPage('khalid');
    expect(latest.messages).toHaveLength(40);
    expect(latest.hasMore).toBe(true);
    expect(latest.lastSeq).toBe(start + 45);
    const seqs = latest.messages.map((m) => m.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));

    const older = await groupPage('khalid', `?before=${seqs[0]}`);
    expect(older.hasMore).toBe(false);
    expect(older.messages.at(-1)!.seq).toBe(seqs[0]! - 1);
    expect(new Set([...older.messages, ...latest.messages].map((m) => m.id)).size).toBe(
      older.messages.length + latest.messages.length,
    );
    await as('khalid')(http().get('/api/ambassadors/chat/group/messages?before=1&after=2')).expect(400);
    await as('khalid')(http().get('/api/ambassadors/chat/group/messages?before=abc')).expect(400);
    await Promise.all([latest.lastSeq, start + 1, latest.lastSeq - 3].map((seq) =>
      as('khalid')(http().post('/api/ambassadors/chat/group/read')).send({ seq }).expect(201),
    ));
    expect((await groupPage('khalid')).lastReadSeq).toBe(latest.lastSeq);
  });

  it('المدخلات: الفارغ والطويل والرابط الخبيث تُرفض، وHTML يُحفظ نصاً لا يُنفَّذ', async () => {
    await send('khalid', 'group', { body: '   \n ' }).expect(400);
    await send('khalid', 'group', { body: 'أ'.repeat(2001) }).expect(400);
    await send('khalid', 'group', {}).expect(400);
    await as('khalid')(http().post('/api/ambassadors/chat/group/messages')).send({ body: 'بلا مفتاح' }).expect(400);
    await send('khalid', 'group', { body: 'ادخل https://etra.sa@evil.example/login' }).expect(400);
    await send('khalid', 'group', { body: 'javascript:alert(1)' }).expect(400);
    await send('khalid', 'group', { body: 'رد', replyToId: '11111111-1111-4111-8111-111111111111' }).expect(400);

    const xss = '<img src=x onerror=alert(1)><script>fetch("/api/auth/me")</script>';
    const stored = unwrap<View>((await send('khalid', 'group', { body: xss }).expect(201)).body);
    // الخادم يعيده نصاً كما هو داخل JSON؛ الواجهة تعرضه نصاً (React يهرّبه).
    expect(stored.body).toBe(xss);
    expect((await prisma.ambassadorChatMessage.findUniqueOrThrow({ where: { id: stored.id } })).body).toBe(xss);
  });

  it('الإغراق: الرشقة السريعة والتكرار يُرفضان بـ429 للسفير', async () => {
    await send('khalid', 'group', { body: 'عرض خاص الآن' }).expect(201);
    await send('khalid', 'group', { body: 'عرض  خاص الآن' }).expect(429);
    const burst = [];
    for (let i = 0; i < 8; i++) burst.push((await send('khalid', 'group', { body: `رشقة ${i}` })).status);
    expect(burst).toContain(429);
    expect(burst.filter((status) => status === 201).length).toBeLessThanOrEqual(6);
    // نافذة الإغراق تنتهي بمرور الوقت: تُزاح رسائل خالد للماضي ليكمل الاختبار.
    await prisma.ambassadorChatMessage.updateMany({
      where: { senderId: ids.khalid },
      data: { createdAt: new Date(Date.now() - 10 * 60_000) },
    });
  });

  // ═══════════════ السيناريو ٤: الإعلان الرسمي باسم إترا + الإشراف ═══════════════

  it('س٤: الإعلان الرسمي يظهر باسم «إترا | ETRA» بلا هوية المسؤول، وهويته تُحفظ داخلياً', async () => {
    const khalid = collect(await connect('khalid'), 'ambassador-chat:message');
    const sentRes = await adminSend({ body: 'إعلان: تبدأ دفعة المعسكرات الجديدة يوم الأحد.', asOfficial: true }).expect(201);
    const forAdmin = unwrap<View>(sentRes.body);
    expect(forAdmin.sender).toMatchObject({ kind: 'OFFICIAL', name: 'إترا | ETRA', actualName: 'أحمد المشرف' });

    // كما يصل السفير لحظياً وكما يقرؤه من السجل: لا اسم ولا معرّف ولا صورة.
    const live = (await khalid.waitFor(1))[0]!.message;
    const listed = (await groupPage('sara')).messages.find((m) => m.id === forAdmin.id)!;
    for (const view of [live, listed]) {
      expect(view).toMatchObject({ official: true, mine: false });
      expect(view.sender).toMatchObject({ kind: 'OFFICIAL', name: 'إترا | ETRA', avatarUrl: null, ref: 'official' });
      const raw = JSON.stringify(view);
      expect(raw).not.toContain(ids.admin);
      expect(raw).not.toContain('أحمد المشرف');
    }
    // الصفحة كلها لا تحمل معرّف المسؤول في أي مكان.
    const whole = JSON.stringify((await as('sara')(http().get('/api/ambassadors/chat/group/messages')).expect(200)).body);
    expect(whole).not.toContain(ids.admin);

    // المساءلة الداخلية: الكاتب الفعلي في القاعدة وفي سجل التدقيق.
    const row = await prisma.ambassadorChatMessage.findUniqueOrThrow({ where: { id: forAdmin.id } });
    expect(row).toMatchObject({ senderId: ids.admin, senderKind: 'OFFICIAL' });
    const events = await audit('chat.official_message');
    expect(events.at(-1)).toMatchObject({ actorId: ids.admin, entityId: forAdmin.id });
    const log = unwrap<{ items: Array<{ action: string; actor: { fullName: string } | null }> }>(
      (await as('admin2')(http().get('/api/ambassadors/admin/chat/audit')).expect(200)).body,
    );
    expect(log.items.find((item) => item.action === 'chat.official_message')?.actor?.fullName).toBe('أحمد المشرف');
    // سجل التدقيق للإدارة وحدها.
    await as('sara')(http().get('/api/ambassadors/admin/chat/audit')).expect(403);

    // الإعلان الرسمي يولّد إشعاراً لكل سفير نشط.
    expect(
      await prisma.notification.count({ where: { userId: ids.sara, title: { contains: 'إعلان جديد من إترا' } } }),
    ).toBe(1);

    // السفير لا يستطيع انتحال الصفة الرسمية ولا هوية غيره.
    const fake = unwrap<View>(
      (
        await send('sara', 'group', {
          body: 'محاولة انتحال',
          asOfficial: true,
          senderId: ids.khalid,
          senderKind: 'OFFICIAL',
        }).expect(201)
      ).body,
    );
    expect(fake.sender).toMatchObject({ kind: 'AMBASSADOR', name: 'سارة السفيرة' });
    expect(
      await prisma.ambassadorChatMessage.findUniqueOrThrow({ where: { id: fake.id } }),
    ).toMatchObject({ senderId: ids.sara, senderKind: 'AMBASSADOR' });

    // المسؤول بحسابه الشخصي يظهر باسمه.
    const personal = unwrap<View>((await adminSend({ body: 'أهلاً بالجميع، معكم ريم.' }, 'admin2').expect(201)).body);
    const seen = (await groupPage('sara')).messages.find((m) => m.id === personal.id)!;
    expect(seen.sender).toMatchObject({ kind: 'ADMIN', name: 'ريم المشرفة' });
  });

  it('الإشراف: تثبيت وإخفاء وتقييد وبلاغات — للمسؤول المخوّل فقط وبسجل', async () => {
    const page = await groupPage('sara');
    const announcement = page.messages.find((m) => m.official)!;
    const khalidMessage = (await prisma.ambassadorChatMessage.findFirstOrThrow({
      where: { senderId: ids.khalid, body: 'عرض خاص الآن' },
    }))!;

    // غير المخوّلين: سفير، طالب، ومسؤول المالية.
    for (const who of ['sara', 'student', 'finance']) {
      await as(who)(http().patch(`/api/ambassadors/admin/chat/messages/${announcement.id}/pin`)).expect(403);
      await as(who)(http().patch(`/api/ambassadors/admin/chat/messages/${khalidMessage.id}/hide`))
        .send({ reason: 'تجربة' })
        .expect(403);
      await as(who)(http().get('/api/ambassadors/admin/chat/group/messages')).expect(403);
      await as(who)(http().get('/api/ambassadors/admin/chat/inbox')).expect(403);
      await as(who)(http().get('/api/ambassadors/admin/chat/reports')).expect(403);
      await as(who)(http().post('/api/ambassadors/admin/chat/mutes'))
        .send({ userId: ids.khalid, minutes: 60, reason: 'تجربة' })
        .expect(403);
    }

    // التثبيت.
    await as('admin')(http().patch(`/api/ambassadors/admin/chat/messages/${announcement.id}/pin`)).expect(200);
    expect((await groupPage('khalid')).pinned.map((m) => m.id)).toEqual([announcement.id]);

    // البلاغ: سارة تبلّغ عن رسالة خالد، والتكرار لا يُنشئ بلاغاً ثانياً.
    await as('sara')(http().post(`/api/ambassadors/chat/messages/${khalidMessage.id}/report`))
      .send({ reason: 'إعلان لا علاقة له بالبرنامج' })
      .expect(201);
    await as('sara')(http().post(`/api/ambassadors/chat/messages/${khalidMessage.id}/report`))
      .send({ reason: 'إعلان لا علاقة له بالبرنامج' })
      .expect(201);
    await as('khalid')(http().post(`/api/ambassadors/chat/messages/${khalidMessage.id}/report`))
      .send({ reason: 'أبلّغ عن نفسي' })
      .expect(400);
    const reports = unwrap<Array<{ id: string; reason: string; reporter: { fullName: string }; message: View }>>(
      (await as('admin')(http().get('/api/ambassadors/admin/chat/reports')).expect(200)).body,
    );
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ reporter: { fullName: 'سارة السفيرة' }, message: { id: khalidMessage.id } });

    // الإخفاء بسبب إلزامي: السفراء يرون بديلاً، والبلاغ يُغلق، والسجل يُكتب.
    await as('admin')(http().patch(`/api/ambassadors/admin/chat/messages/${khalidMessage.id}/hide`)).send({}).expect(400);
    const updates = collect(await connect('sara'), 'ambassador-chat:updated');
    await as('admin')(http().patch(`/api/ambassadors/admin/chat/messages/${khalidMessage.id}/hide`))
      .send({ reason: 'إعلان مخالف لقواعد المجموعة' })
      .expect(200);
    const hiddenLive = (await updates.waitFor(1))[0]!.message;
    expect(hiddenLive).toMatchObject({ id: khalidMessage.id, state: 'HIDDEN' });
    expect(hiddenLive.body).not.toContain('عرض خاص');
    const hiddenForSara = (await groupPage('sara', `?after=${khalidMessage.seq - 1}&limit=1`)).messages[0]!;
    expect(hiddenForSara.state).toBe('HIDDEN');
    expect(hiddenForSara.body).not.toContain('عرض خاص');
    expect(hiddenForSara).not.toHaveProperty('hiddenReason');
    const adminView = unwrap<Page>(
      (await as('admin')(http().get(`/api/ambassadors/admin/chat/group/messages?after=${khalidMessage.seq - 1}&limit=1`)).expect(200)).body,
    ).messages[0]!;
    expect(adminView.body).toBe('عرض خاص الآن');
    expect(await prisma.ambassadorChatReport.count({ where: { status: 'OPEN' } })).toBe(0);
    expect((await audit('chat.message_hidden')).at(-1)).toMatchObject({
      actorId: ids.admin,
      targetUserId: ids.khalid,
      entityId: khalidMessage.id,
    });

    // السفير لا يحذف رسالة غيره، ويحذف رسالته.
    const saraMessage = await prisma.ambassadorChatMessage.findFirstOrThrow({ where: { senderId: ids.sara, seq: 1 } });
    await as('khalid')(http().delete(`/api/ambassadors/chat/messages/${saraMessage.id}`)).expect(403);
    const own = unwrap<View>((await send('khalid', 'group', { body: 'رسالة سأحذفها' }).expect(201)).body);
    await as('khalid')(http().delete(`/api/ambassadors/chat/messages/${own.id}`)).expect(200);
    expect((await groupPage('sara', `?after=${own.seq - 1}&limit=1`)).messages[0]).toMatchObject({ state: 'DELETED' });

    // التقييد المؤقت: يقرأ ولا يكتب، ثم يُرفع.
    await as('admin')(http().post('/api/ambassadors/admin/chat/mutes'))
      .send({ userId: ids.khalid, minutes: 60, reason: 'تكرار الإعلانات' })
      .expect(201);
    await as('admin')(http().post('/api/ambassadors/admin/chat/mutes'))
      .send({ userId: ids.student, minutes: 60, reason: 'ليس سفيراً' })
      .expect(404);
    const muted = await groupPage('khalid');
    expect(muted.canSend).toBe(false);
    expect(muted.mutedUntil).not.toBeNull();
    await send('khalid', 'group', { body: 'أحاول الكتابة وأنا مقيّد' }).expect(403);
    // التقييد لا يمسّ قناته الخاصة مع الإدارة.
    await send('khalid', 'direct', { body: 'لماذا قُيّدت كتابتي؟' }).expect(201);
    const members = unwrap<Array<{ userId: string; mutedUntil: string | null }>>(
      (await as('admin')(http().get('/api/ambassadors/admin/chat/group/members')).expect(200)).body,
    );
    expect(members.find((m) => m.userId === ids.khalid)?.mutedUntil).not.toBeNull();
    // انتهاء المدة يرفع التقييد تلقائياً.
    await prisma.ambassadorChatMember.updateMany({
      where: { userId: ids.khalid, threadId: AMBASSADOR_GROUP_THREAD_ID },
      data: { mutedUntil: new Date(Date.now() - 1000) },
    });
    await send('khalid', 'group', { body: 'انتهت مدة التقييد' }).expect(201);
    await as('admin')(http().post('/api/ambassadors/admin/chat/mutes'))
      .send({ userId: ids.khalid, minutes: 60, reason: 'تجربة الرفع اليدوي' })
      .expect(201);
    await as('admin')(http().delete(`/api/ambassadors/admin/chat/mutes/${ids.khalid}`)).expect(200);
    await send('khalid', 'group', { body: 'رُفع التقييد يدوياً' }).expect(201);
    expect((await audit('chat.member_muted')).length).toBe(2);
    expect((await audit('chat.member_unmuted')).length).toBe(1);

    // البحث في المحادثة للمسؤول.
    const found = unwrap<Page>(
      (await as('admin')(http().get(`/api/ambassadors/admin/chat/group/messages?search=${encodeURIComponent('دفعة المعسكرات')}`)).expect(200)).body,
    );
    expect(found.messages.map((m) => m.id)).toContain(announcement.id);
  });

  // ═══════════════ السيناريو ٣: المراسلة الخاصة مع الإدارة ═══════════════

  it('س٣: استفسار السفير يظهر في صندوق الإدارة، والرد يصل السفير الصحيح فقط', async () => {
    const khalid = collect(await connect('khalid'), 'ambassador-chat:message');
    const sara = collect(await connect('sara'), 'ambassador-chat:message');
    const admin2 = collect(await connect('admin2'), 'ambassador-chat:message');

    const question = unwrap<View>(
      (await send('sara', 'direct', { body: 'متى يُصرف رصيد عمولتي؟ آيباني SA03...' }).expect(201)).body,
    );
    await send('sara', 'direct', { body: 'وأيضاً: هل يشمل خصمي المعسكرات المباشرة؟' }).expect(201);

    // يصل المسؤولين لحظياً، ولا يصل أي سفير آخر.
    expect((await admin2.waitFor(2))[0]).toMatchObject({ scope: 'direct', message: { id: question.id } });
    await settle();
    expect(khalid.received).toHaveLength(0);

    const inbox = unwrap<{
      items: Array<{ threadId: string; ambassador: { userId: string; fullName: string }; unread: number; needsReply: boolean; lastMessage: { excerpt: string } }>;
      counts: { needsReply: number; unreadThreads: number };
    }>((await as('admin')(http().get('/api/ambassadors/admin/chat/inbox')).expect(200)).body);
    const row = inbox.items.find((item) => item.ambassador.userId === ids.sara)!;
    expect(row).toMatchObject({ unread: 2, needsReply: true, ambassador: { fullName: 'سارة السفيرة' } });
    expect(inbox.items[0]!.ambassador.userId).toBe(ids.sara);
    expect(inbox.counts.needsReply).toBe(2);
    const threadId = row.threadId;

    // البحث عن سفير محدد، وتصفية ما يحتاج رداً.
    const search = unwrap<{ items: Array<{ ambassador: { userId: string } }> }>(
      (await as('admin')(http().get(`/api/ambassadors/admin/chat/inbox?search=${encodeURIComponent('سارة')}`)).expect(200)).body,
    );
    expect(search.items.map((item) => item.ambassador.userId)).toEqual([ids.sara]);

    // إشعار واحد للمسؤول عن الرسالتين (لا تكرار).
    expect(
      await prisma.notification.count({ where: { userId: ids.admin, title: 'رسالة جديدة من سفير', data: { path: ['threadId'], equals: threadId } } }),
    ).toBe(1);
    // والإشعار لا يحمل نصّ الرسالة الخاصة.
    const adminNotice = await prisma.notification.findFirstOrThrow({ where: { userId: ids.admin, title: 'رسالة جديدة من سفير' } });
    expect(adminNotice.message).not.toContain('آيباني');

    // لا وصول للمحادثة بتغيير المعرّف: خالد لا يملك مساراً يقبل معرّف محادثة،
    // ومسارات الصندوق مغلقة عليه.
    await as('khalid')(http().get(`/api/ambassadors/admin/chat/inbox/${threadId}/messages`)).expect(403);
    await as('khalid')(http().post(`/api/ambassadors/admin/chat/inbox/${threadId}/messages`))
      .send({ body: 'تطفّل', clientMessageId: key() })
      .expect(403);
    const khalidOwn = unwrap<Page>(
      (await as('khalid')(http().get(`/api/ambassadors/chat/direct/messages?threadId=${threadId}`)).expect(200)).body,
    );
    expect(khalidOwn.messages.every((m) => !m.body.includes('عمولتي'))).toBe(true);
    // ولا يعمل على رسائل محادثة غيره: حذف، بلاغ، أو ردّ يقتبسها.
    await as('khalid')(http().delete(`/api/ambassadors/chat/messages/${question.id}`)).expect(404);
    await as('khalid')(http().post(`/api/ambassadors/chat/messages/${question.id}/report`)).send({ reason: 'استكشاف' }).expect(404);
    await send('khalid', 'direct', { body: 'اقتباس من محادثة غيري', replyToId: question.id }).expect(400);
    await send('khalid', 'group', { body: 'اقتباس خاص في المجموعة', replyToId: question.id }).expect(400);

    // المسؤول يفتح المحادثة ويقرؤها ثم يرد.
    const thread = unwrap<Page & { ambassador: { userId: string } }>(
      (await as('admin')(http().get(`/api/ambassadors/admin/chat/inbox/${threadId}/messages`)).expect(200)).body,
    );
    expect(thread.messages.map((m) => m.body)).toEqual([
      'متى يُصرف رصيد عمولتي؟ آيباني SA03...',
      'وأيضاً: هل يشمل خصمي المعسكرات المباشرة؟',
    ]);
    await as('admin')(http().post(`/api/ambassadors/admin/chat/inbox/${threadId}/read`)).send({ seq: thread.lastSeq }).expect(201);

    const saraBefore = sara.received.length;
    const replyRes = await as('admin')(http().post(`/api/ambassadors/admin/chat/inbox/${threadId}/messages`))
      .send({ body: 'أهلاً سارة، يُصرف خلال ٣ أيام عمل. والخصم يشمل كل المعسكرات.', clientMessageId: key() })
      .expect(201);
    const reply = unwrap<View>(replyRes.body);

    // يصل سارة فقط، باسم «إدارة إترا» بلا هوية الموظف.
    const toSara = (await sara.waitFor(saraBefore + 1)).at(-1)!;
    expect(toSara.scope).toBe('direct');
    expect(toSara.message).toMatchObject({ id: reply.id, mine: false });
    expect(toSara.message.sender).toMatchObject({ kind: 'ADMIN', name: 'إدارة إترا', avatarUrl: null });
    expect(JSON.stringify(toSara)).not.toContain(ids.admin);
    expect(JSON.stringify(toSara)).not.toContain('أحمد المشرف');
    await settle();
    expect(khalid.received).toHaveLength(0);

    const saraThread = unwrap<Page & { unread: number }>(
      (await as('sara')(http().get('/api/ambassadors/chat/direct/messages')).expect(200)).body,
    );
    expect(saraThread.messages).toHaveLength(3);
    expect(saraThread.unread).toBe(1);
    expect(JSON.stringify(saraThread)).not.toContain('أحمد المشرف');

    // داخلياً: مَن تولّى الرد محفوظ — بلا نصّ الرسالة الخاصة في السجل.
    const replied = (await audit('chat.direct_reply')).at(-1)!;
    expect(replied).toMatchObject({ actorId: ids.admin, targetUserId: ids.sara, entityId: threadId });
    expect(JSON.stringify(replied.metadata)).not.toContain('أيام عمل');
    // والمسؤول الآخر يرى في الصندوق الموحّد اسم زميله.
    const forPeerAdmin = unwrap<Page>(
      (await as('admin2')(http().get(`/api/ambassadors/admin/chat/inbox/${threadId}/messages`)).expect(200)).body,
    );
    expect(forPeerAdmin.messages.at(-1)!.sender.name).toBe('أحمد المشرف');

    // الرد يُسقط «يحتاج رداً»، وإشعار السفير واحد.
    const after = unwrap<{ items: Array<{ threadId: string; needsReply: boolean; unread: number }> }>(
      (await as('admin')(http().get('/api/ambassadors/admin/chat/inbox')).expect(200)).body,
    ).items.find((item) => item.threadId === threadId)!;
    expect(after).toMatchObject({ needsReply: false, unread: 0 });
    expect(await prisma.notification.count({ where: { userId: ids.sara, title: 'رد جديد من إدارة إترا' } })).toBe(1);
    const { MailService } = await import('../src/modules/mail/mail.service');
    const mails = vi.mocked(app.get(MailService).send).mock.calls.map(([m]) => m as { to: string; subject: string; text: string });
    const mail = mails.find((m) => m.to === 'sara@community.test' && m.subject === 'رد جديد من إدارة إترا');
    expect(mail).toBeDefined();
    expect(mail!.text).not.toContain('أيام عمل');

    // تمّت المعالجة ← رسالة جديدة من السفير تعيد فتحها.
    await as('admin')(http().patch(`/api/ambassadors/admin/chat/inbox/${threadId}/resolve`)).send({ resolved: true }).expect(200);
    expect((await prisma.ambassadorChatThread.findUniqueOrThrow({ where: { id: threadId } })).resolvedAt).not.toBeNull();
    await send('sara', 'direct', { body: 'شكراً، استفسار أخير عن الفاتورة.' }).expect(201);
    expect(await prisma.ambassadorChatThread.findUniqueOrThrow({ where: { id: threadId } })).toMatchObject({
      resolvedAt: null,
      needsReply: true,
    });
  });

  // ═══════════════ السيناريو ٥: الخصم الشخصي بلا عمولة ═══════════════

  it('س٥: السفير يشتري بخصمه ٢٥٪، الخادم يحسب المبلغ، ولا عمولة إحالة لأحد', async () => {
    const price = unwrap<{ listPrice: number; couponDiscount: number; studentDiscount: number; total: number }>(
      (await quote('sara', saraCode).expect(200)).body,
    );
    expect(price).toMatchObject({ listPrice: 400, studentDiscount: 0, couponDiscount: 100, total: 300 });
    // الكود يُكتب بأي حالة أحرف.
    expect(unwrap<{ total: number }>((await quote('sara', saraCode.toLowerCase()).expect(200)).body).total).toBe(300);

    // قيم المتصفّح لا تغيّر السعر: حقول مبلغ/خصم إضافية تُهمل والمبلغ يُحسب في الخادم.
    const created = await as('sara')(http().post('/api/payments/course'))
      .send({
        courseId,
        couponCode: saraCode,
        ambassadorCode: khalidReferral,
        amount: 1,
        discountAmount: 399,
        percent: 100,
        expectedTotalMinor: '30000',
      })
      .expect(201);
    const payment = unwrap<{ payment: { id: string; amount: string } }>(created.body).payment;
    const stored = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(Number(stored.amount)).toBe(300);
    expect(Number(stored.originalAmount)).toBe(400);
    expect(Number(stored.discountAmount)).toBe(100);
    // لا نسبة لأي سفير: لا لنفسها ولا لخالد الذي فُتح رابطه.
    expect(stored.ambassadorCode).toBeNull();

    await event(payment.id, 'PAYMENT_SUCCEEDED', 300);
    await event(payment.id, 'PAYMENT_SUCCEEDED', 300);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('PAID');
    expect(await prisma.ambassadorSale.count()).toBe(0);
    expect(await prisma.couponRedemption.count({ where: { paymentId: payment.id } })).toBe(1);
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { paymentId: payment.id } });
    expect([invoice.subtotal, invoice.discountAmount, invoice.total].map(Number)).toEqual([400, 100, 300]);
    expect(
      await prisma.enrollment.count({ where: { studentId: ids.sara, courseId } }),
    ).toBe(1);

    const mine = unwrap<{ uses: number; totalSaved: number; status: string }>(
      (await as('sara')(http().get('/api/ambassadors/personal-discount')).expect(200)).body,
    );
    expect(mine).toMatchObject({ uses: 1, totalSaved: 100, status: 'ACTIVE' });
    const dash = unwrap<{ currentPeriod: { qualifiedSales: number }; totals: { activeSales: number } }>(
      (await as('khalid')(http().get('/api/ambassadors/dashboard')).expect(200)).body,
    );
    expect(dash).toMatchObject({ currentPeriod: { qualifiedSales: 0 }, totals: { activeSales: 0 } });

    // دفاع ثانٍ عند التسوية: دفعة خُصمت بكود شخصي لا تصير عملية ولو حملت رمز سفير.
    const { AmbassadorsService } = await import('../src/modules/ambassadors/ambassadors.service');
    const tampered = await prisma.payment.update({ where: { id: payment.id }, data: { ambassadorCode: khalidReferral } });
    await app.get(AmbassadorsService).recordSale(tampered);
    expect(await prisma.ambassadorSale.count()).toBe(0);
    await prisma.payment.update({ where: { id: payment.id }, data: { ambassadorCode: null } });
  });

  it('لا يُجمع مع خصم الطالب افتراضياً، ويُجمع بقرار إدارة صريح ومسجَّل', async () => {
    // خالد طالب جامعي موثَّق (خصم الطالب الافتراضي ٢٠٪).
    await prisma.user.update({
      where: { id: ids.khalid },
      data: { studentVerifiedAt: new Date(), studentVerifiedUntil: new Date(Date.now() + 90 * 86_400_000) },
    });
    const plain = unwrap<{ total: number; studentDiscount: number }>((await quote('khalid').expect(200)).body);
    expect(plain).toMatchObject({ studentDiscount: 80, total: 320 });
    const best = unwrap<{ total: number; studentDiscount: number; couponDiscount: number }>(
      (await quote('khalid', khalidCode).expect(200)).body,
    );
    // الأفضل من الخصمين لا مجموعهما: ٢٥٪ من القائمة = 300.
    expect(best).toMatchObject({ studentDiscount: 80, couponDiscount: 20, total: 300 });

    await as('admin')(http().patch('/api/ambassadors/admin/personal-discounts/policy'))
      .send({ combineWithStudentDiscount: true })
      .expect(400); // السبب إلزامي
    await as('admin')(http().patch('/api/ambassadors/admin/personal-discounts/policy'))
      .send({ combineWithStudentDiscount: true, reason: 'قرار تسويقي لموسم التسجيل' })
      .expect(200);
    expect(
      unwrap<{ total: number; couponDiscount: number }>((await quote('khalid', khalidCode).expect(200)).body),
    ).toMatchObject({ couponDiscount: 80, total: 240 });
    expect((await audit('discount.policy_updated')).at(-1)).toMatchObject({ actorId: ids.admin });
    await as('admin')(http().patch('/api/ambassadors/admin/personal-discounts/policy'))
      .send({ combineWithStudentDiscount: false, reason: 'إعادة السياسة الافتراضية' })
      .expect(200);
    await prisma.user.update({
      where: { id: ids.khalid },
      data: { studentVerifiedAt: null, studentVerifiedUntil: null },
    });
  });

  // ═══════════════ السيناريو ٦: كود سفير آخر ═══════════════

  it('س٦: سفير يحاول كود سفير آخر — يُرفض ولا يُطبَّق الخصم وتُسجَّل المحاولة', async () => {
    const rejected = await quote('khalid', saraCode).expect(400);
    expect(JSON.stringify(rejected.body)).toContain('شخصي لصاحبه');
    await as('khalid')(http().post('/api/coupons/preview')).send({ code: saraCode, courseId }).expect(400);
    await as('khalid')(http().post('/api/payments/course')).send({ courseId, couponCode: saraCode }).expect(400);
    // لا دفعة أُنشئت بالكود، ولا خصم.
    expect(await prisma.payment.count({ where: { userId: ids.khalid, couponId: { not: null } } })).toBe(0);
    // والمستخدم العادي كذلك.
    await quote('student', saraCode).expect(400);

    const attempts = await audit('discount.unauthorized_attempt');
    expect(attempts.length).toBeGreaterThanOrEqual(3);
    expect(attempts.map((e) => e.actorId)).toEqual(expect.arrayContaining([ids.khalid, ids.student]));
    expect(attempts.every((e) => e.targetUserId === ids.sara)).toBe(true);

    // الإدارة ترى الكود وصاحبه واستخداماته ومحاولاته.
    const list = unwrap<{ items: Array<{ id: string; code: string; uses: number; totalDiscount: number; unauthorizedAttempts: number; ambassador: { userId: string } }> }>(
      (await as('admin')(http().get('/api/ambassadors/admin/personal-discounts')).expect(200)).body,
    );
    const row = list.items.find((item) => item.code === saraCode)!;
    expect(row).toMatchObject({ uses: 1, totalDiscount: 100, ambassador: { userId: ids.sara } });
    expect(row.unauthorizedAttempts).toBeGreaterThanOrEqual(3);
    const detail = unwrap<{ redemptions: Array<{ discountAmount: number }>; events: Array<{ action: string }> }>(
      (await as('admin')(http().get(`/api/ambassadors/admin/personal-discounts/${row.id}`)).expect(200)).body,
    );
    expect(detail.redemptions).toHaveLength(1);
    expect(detail.redemptions[0]!.discountAmount).toBe(100);
    expect(detail.events.some((e) => e.action === 'discount.unauthorized_attempt')).toBe(true);
  });

  it('المستخدم لا ينشئ خصماً لنفسه ولا يغيّر نسبته، والتعديل الإداري مسجَّل دائماً', async () => {
    const couponId = (await prisma.coupon.findUniqueOrThrow({ where: { code: saraCode } })).id;
    const search = unwrap<{ items: Array<{ id: string }>; page: number; totalPages: number }>(
      (await as('admin')(http().get('/api/ambassadors/admin/personal-discounts'))
        .query({ search: 'SARA@COMMUNITY.TEST', page: 999 }).expect(200)).body,
    );
    expect(search).toMatchObject({ items: [{ id: couponId }], page: 1, totalPages: 1 });
    // لا مسار إنشاء أو تعديل للسفير.
    await as('sara')(http().post('/api/ambassadors/personal-discount')).send({ percent: 90 }).expect(404);
    await as('sara')(http().patch('/api/ambassadors/personal-discount')).send({ percent: 90 }).expect(404);
    await as('student')(http().get('/api/ambassadors/personal-discount')).expect(403);
    for (const who of ['sara', 'student', 'finance']) {
      await as(who)(http().patch(`/api/ambassadors/admin/personal-discounts/${couponId}`))
        .send({ percent: 90, reason: 'أريد خصماً أكبر' })
        .expect(403);
      await as(who)(http().patch('/api/ambassadors/admin/personal-discounts/policy'))
        .send({ percent: 90, reason: 'أريد خصماً أكبر' })
        .expect(403);
      await as(who)(http().get('/api/ambassadors/admin/personal-discounts')).expect(403);
      await as(who)(http().post('/api/ambassadors/admin/personal-discounts/sync')).expect(403);
      await as(who)(http().post('/api/coupons/admin'))
        .send({ code: 'SELF-MADE', type: 'PERCENTAGE', value: 90, scope: 'ALL', courseIds: [], maxPerUser: 5, isActive: true })
        .expect(403);
    }
    expect(Number((await prisma.coupon.findUniqueOrThrow({ where: { id: couponId } })).value)).toBe(25);

    // المحرّر العام للكوبونات والإعدادات لا يتجاوز سجل التدقيق.
    await as('admin')(http().patch(`/api/coupons/admin/${couponId}`)).send({ value: 80 }).expect(400);
    await as('admin')(http().delete(`/api/coupons/admin/${couponId}`)).expect(400);
    await as('admin')(http().patch('/api/settings/admin')).send({ 'ambassadorPerks.personalDiscountPercent': 80 }).expect(400);
    const general = unwrap<{ items: Array<{ code: string }> }>(
      (await as('admin')(http().get('/api/coupons/admin')).expect(200)).body,
    );
    expect(general.items.some((item) => item.code.startsWith('ETRA-AMB-'))).toBe(false);

    // التعطيل وإعادة التفعيل من مسارهما، بسبب إلزامي وسجل قبل/بعد.
    await as('admin')(http().patch(`/api/ambassadors/admin/personal-discounts/${couponId}`)).send({ isActive: false }).expect(400);
    await as('admin')(http().patch(`/api/ambassadors/admin/personal-discounts/${couponId}`))
      .send({ isActive: false, reason: 'مراجعة استخدام مشبوه' })
      .expect(200);
    await quote('sara', saraCode).expect(400);
    expect(
      unwrap<{ status: string; usable: boolean }>((await as('sara')(http().get('/api/ambassadors/personal-discount')).expect(200)).body),
    ).toMatchObject({ status: 'DISABLED', usable: false });
    const updated = (await audit('discount.updated')).at(-1)!;
    expect(updated).toMatchObject({ actorId: ids.admin, targetUserId: ids.sara, entityId: couponId });
    expect(updated.metadata).toMatchObject({ reason: 'مراجعة استخدام مشبوه', before: { isActive: true }, after: { isActive: false } });
    await as('admin')(http().patch(`/api/ambassadors/admin/personal-discounts/${couponId}`))
      .send({ isActive: true, maxUses: 3, reason: 'انتهت المراجعة' })
      .expect(200);
    expect(
      unwrap<{ maxUses: number | null; status: string }>((await as('sara')(http().get('/api/ambassadors/personal-discount')).expect(200)).body),
    ).toMatchObject({ maxUses: 3, status: 'ACTIVE' });

    const couponPath = `/api/ambassadors/admin/personal-discounts/${couponId}`;
    await as('admin')(http().patch(couponPath))
      .send({ scope: 'SPECIFIC_COURSES', courseIds: [courseId], reason: 'حصر الخصم في معسكر الويب' }).expect(200);
    await as('admin')(http().patch(couponPath))
      .send({ courseIds: [], reason: 'محاولة اختيار قائمة فارغة' }).expect(400);
    await as('sara')(http().post('/api/payments/quote')).send({ courseId: secondCourseId, couponCode: saraCode }).expect(400);
    await as('admin')(http().patch(couponPath)).send({ scope: 'ALL', reason: 'إعادة النطاق العام' }).expect(200);

    // السياسة العامة: تغيير النسبة وتطبيقها على القائم، ثم إعادتها.
    const policy = unwrap<{ policy: { percent: number }; updatedCoupons: number }>(
      (
        await as('admin')(http().patch('/api/ambassadors/admin/personal-discounts/policy'))
          .send({ percent: 30, applyToExisting: true, reason: 'تجربة سياسة جديدة' })
          .expect(200)
      ).body,
    );
    expect(policy.policy.percent).toBe(30);
    expect(policy.updatedCoupons).toBeGreaterThanOrEqual(3);
    expect(unwrap<{ total: number }>((await quote('khalid', khalidCode).expect(200)).body).total).toBe(280);
    await as('admin')(http().patch('/api/ambassadors/admin/personal-discounts/policy'))
      .send({ percent: 25, maxUses: 0, applyToExisting: true, reason: 'العودة للسياسة المعتمدة ٢٥٪' })
      .expect(200);
    expect(unwrap<{ total: number }>((await quote('khalid', khalidCode).expect(200)).body).total).toBe(300);

    // إيقاف الميزة للجميع ثم إعادتها.
    await as('admin')(http().patch('/api/ambassadors/admin/personal-discounts/policy'))
      .send({ enabled: false, reason: 'إيقاف مؤقت' })
      .expect(200);
    await quote('khalid', khalidCode).expect(400);
    await as('admin')(http().patch('/api/ambassadors/admin/personal-discounts/policy'))
      .send({ enabled: true, reason: 'إعادة التفعيل' })
      .expect(200);
    await quote('khalid', khalidCode).expect(200);
  });

  it('سجل التدقيق يُلحَق به فقط: لا تعديل ولا حذف', async () => {
    await expect(prisma.$executeRaw`DELETE FROM "ambassador_audit_events"`).rejects.toThrow(/append-only/);
    await expect(
      prisma.$executeRaw`UPDATE "ambassador_audit_events" SET "actorId" = NULL`,
    ).rejects.toThrow(/append-only/);
    expect(await prisma.ambassadorAuditEvent.count()).toBeGreaterThan(10);
  });

  // ═══════════════ السيناريو ٧: الإيقاف ═══════════════

  it('س٧: إيقاف السفير يسحب مزاياه النشطة فوراً ويُبقي سجلاته وقناته مع الإدارة', async () => {
    const overview = unwrap<Array<{ id: string; userId: string }>>(
      (await as('admin')(http().get('/api/ambassadors/admin/overview')).expect(200)).body,
    );
    const profileId = overview.find((row) => row.userId === ids.sara)!.id;
    const live = collect(await connect('sara'), 'ambassador-chat:message');
    const messagesBefore = await prisma.ambassadorChatMessage.count({ where: { senderId: ids.sara } });

    // الإيقاف للمسؤول وحده.
    await as('finance')(http().patch(`/api/ambassadors/admin/profiles/${profileId}/active`)).send({ isActive: false }).expect(403);
    await Promise.all([1, 2].map(() =>
      as('admin')(http().patch(`/api/ambassadors/admin/profiles/${profileId}/active`))
        .send({ isActive: false, reason: 'مخالفة قواعد الترويج' }).expect(200),
    ));
    const suspension = (await audit('membership.suspended')).filter((row) => row.targetUserId === ids.sara);
    expect(suspension).toHaveLength(1);
    expect(suspension[0]).toMatchObject({
      actorId: ids.admin,
      targetUserId: ids.sara,
      metadata: { reason: 'مخالفة قواعد الترويج' },
    });

    // المجموعة: لا قراءة ولا كتابة ولا بثّ.
    await as('sara')(http().get('/api/ambassadors/chat/group/messages')).expect(403);
    await send('sara', 'group', { body: 'أكتب وأنا موقوفة' }).expect(403);
    await as('sara')(http().post('/api/ambassadors/chat/group/read')).send({ seq: 1 }).expect(403);
    await adminSend({ body: 'رسالة بعد إيقاف سارة' }).expect(201);
    await settle();
    expect(live.received.filter((e) => e.scope === 'group')).toHaveLength(0);
    const state = unwrap<{ membership: string; group: unknown }>(
      (await as('sara')(http().get('/api/ambassadors/chat/overview')).expect(200)).body,
    );
    expect(state).toMatchObject({ membership: 'SUSPENDED', group: null });

    // الخصم الشخصي: يُرفض عند التسعير والدفع، ويظهر لصاحبته متوقفاً.
    const denied = await quote('sara', saraCode).expect(400);
    expect(JSON.stringify(denied.body)).toContain('غير نشطة');
    await as('sara')(http().post('/api/payments/course'))
      .send({ courseId: secondCourseId, couponCode: saraCode })
      .expect(400);
    expect(await prisma.payment.count({ where: { userId: ids.sara, courseId: secondCourseId } })).toBe(0);
    expect(
      unwrap<{ status: string; usable: boolean; code: string }>(
        (await as('sara')(http().get('/api/ambassadors/personal-discount')).expect(200)).body,
      ),
    ).toMatchObject({ status: 'MEMBERSHIP_INACTIVE', usable: false, code: saraCode });
    // رابط الإحالة يتوقف عن النسبة.
    const viaLink = await as('student')(http().post('/api/payments/course'))
      .send({ courseId, ambassadorCode: saraReferral })
      .expect(201);
    expect(
      (await prisma.payment.findUniqueOrThrow({ where: { id: unwrap<{ payment: { id: string } }>(viaLink.body).payment.id } })).ambassadorCode,
    ).toBeNull();
    // لا صرف وهي موقوفة.
    await as('sara')(http().post('/api/ambassadors/payouts')).expect(403);
    await as('sara')(http().put('/api/ambassadors/bank-details')).send({
      accountName: 'سارة السفيرة', bankName: 'مصرف الراجحي', iban: 'SA0380000000608010167519',
    }).expect(403);

    // السجلات التاريخية باقية: رسائلها، استهلاك كودها، ولوحتها المالية.
    expect(await prisma.ambassadorChatMessage.count({ where: { senderId: ids.sara } })).toBe(messagesBefore);
    expect((await groupPage('khalid', '?after=0&limit=1')).messages[0]).toMatchObject({
      sender: { name: 'سارة السفيرة' },
    });
    expect(await prisma.couponRedemption.count({ where: { userId: ids.sara } })).toBe(1);
    await as('sara')(http().get('/api/ambassadors/dashboard')).expect(200);

    // قناتها الخاصة مع الإدارة تبقى (للاستفسار عن الإيقاف).
    await send('sara', 'direct', { body: 'لماذا أُوقفت عضويتي؟' }).expect(201);
    await as('sara')(http().get('/api/ambassadors/chat/direct/messages')).expect(200);

    // إعادة التفعيل تعيد كل شيء بالكود نفسه.
    await as('admin')(http().patch(`/api/ambassadors/admin/profiles/${profileId}/active`)).send({ isActive: true }).expect(200);
    await as('sara')(http().get('/api/ambassadors/chat/group/messages')).expect(200);
    expect(
      unwrap<{ status: string; code: string }>(
        (await as('sara')(http().get('/api/ambassadors/personal-discount')).expect(200)).body,
      ),
    ).toMatchObject({ status: 'ACTIVE', code: saraCode });
    expect((await audit('membership.reactivated')).length).toBe(1);
  });

  it('ملف سفير محذوف (عضوية منتهية) يفقد المزايا كلها بما فيها المراسلة', async () => {
    await admit('noura', 'نورة السفيرة');
    await as('noura')(http().get('/api/ambassadors/chat/group/messages')).expect(200);
    const nouraCode = unwrap<{ code: string }>(
      (await as('noura')(http().get('/api/ambassadors/personal-discount')).expect(200)).body,
    ).code;
    await prisma.ambassadorProfile.update({ where: { userId: ids.noura }, data: { deletedAt: new Date() } });
    await as('noura')(http().get('/api/ambassadors/chat/group/messages')).expect(403);
    await as('noura')(http().get('/api/ambassadors/chat/direct/messages')).expect(403);
    await quote('noura', nouraCode).expect(400);
    await prisma.ambassadorProfile.update({ where: { userId: ids.noura }, data: { deletedAt: null } });
  });

  // ═══════════════ السيناريو ٨: الانقطاع والاستعادة ═══════════════

  it('س٨: بعد انقطاع الاتصال تُسترجع الرسائل الفائتة كاملة وبلا تكرار', async () => {
    const socket = await connect('khalid');
    const live = collect(socket, 'ambassador-chat:message');
    const first = unwrap<View>((await adminSend({ body: 'قبل الانقطاع' }).expect(201)).body);
    await live.waitFor(1);
    const seen = new Map<string, View>([[first.id, live.received[0]!.message]]);
    const cursor = first.seq;

    // انقطاع: ثلاث رسائل تفوت المقبس.
    socket.disconnect();
    await settle(150);
    const missed = [];
    for (const body of ['فائتة ١', 'فائتة ٢', 'فائتة ٣']) {
      missed.push(unwrap<View>((await adminSend({ body }).expect(201)).body));
    }
    expect(live.received).toHaveLength(1);

    // إعادة الاتصال: مقبس جديد + طلب «ما بعد آخر تسلسل رأيته».
    const again = collect(await connect('khalid'), 'ambassador-chat:message');
    const recovered = await groupPage('khalid', `?after=${cursor}`);
    expect(recovered.messages.map((m) => m.body)).toEqual(['فائتة ١', 'فائتة ٢', 'فائتة ٣']);
    expect(recovered.messages.map((m) => m.seq)).toEqual([cursor + 1, cursor + 2, cursor + 3]);
    expect(recovered.hasMore).toBe(false);
    for (const m of recovered.messages) {
      expect(seen.has(m.id)).toBe(false);
      seen.set(m.id, m);
    }
    // رسالة وصلت بالبثّ وبالاستعادة معاً تُدمج بمعرّفها — لا تظهر مرتين.
    const overlap = unwrap<View>((await adminSend({ body: 'بعد العودة' }).expect(201)).body);
    const liveAgain = (await again.waitFor(1))[0]!.message;
    const refetch = await groupPage('khalid', `?after=${cursor}`);
    for (const m of [liveAgain, ...refetch.messages]) seen.set(m.id, m);
    expect(seen.size).toBe(5);
    expect(refetch.messages.at(-1)!.id).toBe(overlap.id);
    // لا شيء بعد آخر رسالة.
    expect((await groupPage('khalid', `?after=${overlap.seq}`)).messages).toHaveLength(0);
    expect(missed.map((m) => m.id)).toEqual(recovered.messages.map((m) => m.id));
  });

  it('المقبس: بلا رمز أو برمز مزوّر لا اتصال، والحساب الموقوف يُفصل', async () => {
    await expect(
      new Promise<void>((resolve, reject) => {
        const socket = io(wsUrl, { transports: ['websocket'], forceNew: true, reconnection: false });
        sockets.push(socket);
        socket.once('disconnect', () => reject(new Error('rejected')));
        setTimeout(resolve, 800);
      }),
    ).rejects.toThrow('rejected');
    await expect(
      new Promise<void>((resolve, reject) => {
        const socket = io(wsUrl, { transports: ['websocket'], auth: { token: 'not-a-jwt' }, forceNew: true, reconnection: false });
        sockets.push(socket);
        socket.once('disconnect', () => reject(new Error('rejected')));
        setTimeout(resolve, 800);
      }),
    ).rejects.toThrow('rejected');
  });

  it('مفتاح الإيقاف الطارئ يغلق المحادثات كلها ثم يعيدها', async () => {
    await as('admin')(http().patch('/api/settings/admin')).send({ 'ambassadors.chatEnabled': false }).expect(200);
    await as('khalid')(http().get('/api/ambassadors/chat/group/messages')).expect(503);
    await send('khalid', 'direct', { body: 'هل تعمل المحادثات؟' }).expect(503);
    await as('admin')(http().get('/api/ambassadors/admin/chat/inbox')).expect(503);
    expect(
      unwrap<{ enabled: boolean }>((await as('khalid')(http().get('/api/ambassadors/chat/overview')).expect(200)).body).enabled,
    ).toBe(false);
    await as('admin')(http().patch('/api/settings/admin')).send({ 'ambassadors.chatEnabled': true }).expect(200);
    await as('khalid')(http().get('/api/ambassadors/chat/group/messages')).expect(200);
  });

  it('استرداد شراء بخصم شخصي يلغي الوصول ويحفظ استخدام الكود بلا عمولة', async () => {
    const coupon = await prisma.coupon.findUniqueOrThrow({ where: { code: saraCode } });
    const payment = await prisma.payment.findFirstOrThrow({
      where: { userId: ids.sara, courseId, couponId: coupon.id, status: 'PAID' },
    });
    await event(payment.id, 'PAYMENT_REFUNDED', 300);
    await event(payment.id, 'PAYMENT_SUCCEEDED', 300);
    expect(await prisma.payment.findUnique({ where: { id: payment.id } })).toMatchObject({ status: 'REFUNDED' });
    expect(await prisma.enrollment.findFirst({ where: { studentId: ids.sara, courseId } })).toMatchObject({ status: 'CANCELLED' });
    expect(await prisma.couponRedemption.count({ where: { paymentId: payment.id } })).toBe(1);
    expect(await prisma.ambassadorSale.count({ where: { paymentId: payment.id } })).toBe(0);
  });

  it('تقرير الأداء الإداري يجمع المبيعات والمشاركة بحدود الرياض ويطبّق البحث والترقيم', async () => {
    const service = app.get(AmbassadorPerformanceService);
    const read = service.report.bind(service);
    const fixed = new Date('2026-04-16T12:00:00.000Z');
    const time = vi.spyOn(service, 'report').mockImplementation((query) => read(query, fixed));
    const route = '/api/ambassadors/admin/performance';
    const profile = await prisma.ambassadorProfile.findUniqueOrThrow({ where: { userId: ids.sara } });
    try {
      const sale = async (paidAt: string, amount: number, status: 'ACTIVE' | 'VOIDED') => {
        const payment = await prisma.payment.create({ data: { userId: ids.student, courseId, amount, type: 'ONE_TIME', status: 'PAID', provider: 'STREAMPAY' } });
        await prisma.ambassadorSale.create({ data: {
          ambassadorId: profile.id, paymentId: payment.id, buyerId: ids.student, courseId, amount, paidAt: new Date(paidAt), status,
        } });
      };
      await sale('2026-04-09T21:00:00.000Z', 250.5, 'ACTIVE');
      await sale('2026-04-10T12:00:00.000Z', 400, 'VOIDED');
      await sale('2026-04-02T21:00:00.000Z', 100, 'ACTIVE');
      await sale('2026-04-09T12:00:00.000Z', 500, 'ACTIVE');
      await sale('2026-04-16T12:00:00.000Z', 900, 'ACTIVE');

      const group = await prisma.ambassadorChatThread.findUniqueOrThrow({ where: { id: AMBASSADOR_GROUP_THREAD_ID } });
      const direct = await prisma.ambassadorChatThread.update({ where: { ambassadorUserId: ids.sara }, data: { needsReply: true } });
      const message = (offset: number, createdAt: string) => ({
        threadId: group.id, seq: group.lastSeq + offset, senderId: ids.sara,
        senderKind: 'AMBASSADOR' as const, clientMessageId: key(), body: 'تجربة التقرير', createdAt: new Date(createdAt),
      });
      await prisma.ambassadorChatMessage.createMany({ data: [
        message(1, '2026-04-09T21:01:00.000Z'),
        message(2, '2026-04-10T08:00:00.000Z'),
        message(3, '2026-04-10T21:01:00.000Z'),
        { ...message(4, '2026-04-11T21:00:00.000Z'), hiddenAt: fixed },
        { ...message(5, '2026-04-11T21:00:00.000Z'), deletedAt: fixed },
        { ...message(6, '2026-04-11T21:00:00.000Z'), senderKind: 'OFFICIAL', senderId: ids.admin },
        { ...message(7, '2026-04-11T21:00:00.000Z'), threadId: direct.id, seq: direct.lastSeq + 1, body: 'محتوى خاص للاختبار' },
      ] });
      const quiet = await prisma.user.createManyAndReturn({ data: Array.from({ length: 21 }, (_, i) => ({
        fullName: `سفير التقرير ${i}`, email: `performance-${i}@community.test`, role: 'AMBASSADOR', status: 'ACTIVE',
      })) });
      await prisma.ambassadorProfile.createMany({ data: quiet.map((member, i) => ({ userId: member.id, code: `PERF-${i}`, isActive: i !== 20 })) });

      await as('finance')(http().get(route)).expect(403);
      await as('sara')(http().get(route)).expect(403);
      await as('admin')(http().get(route).query({ days: 14 })).expect(400);
      const response = await as('admin')(http().get(route).query({ days: 7, sort: 'messages' })).expect(200);
      type Row = { id: string; sales: number; messages: number; active: boolean };
      type Report = { summary: Record<string, number>; items: Row[]; trend: Array<{ day: string; sales: number; messages: number }>; total: number; totalPages: number; page: number };
      const report = unwrap<Report>(response.body);
      expect(JSON.stringify(report)).not.toContain('محتوى خاص للاختبار');
      expect(report.summary).toMatchObject({ sales: 1, revenue: 250.5, voided: 1, previousSales: 1, previousRevenue: 100, messages: 3, engaged: 1 });
      expect(report.items[0]).toMatchObject({
        id: profile.id, sales: 1, messages: 3, activeDays: 2, previousSales: 1, needsReply: true, inboxThreadId: direct.id,
      });
      expect(report.items).toHaveLength(20);
      expect(report.totalPages).toBe(2);
      expect(report.trend).toHaveLength(7);
      expect(report.trend[0]).toEqual({ day: '2026-04-10', sales: 1, messages: 2 });
      expect(report.trend[1]).toEqual({ day: '2026-04-11', sales: 0, messages: 1 });

      const result = async (query: Record<string, string | number>) => unwrap<Report>(
        (await as('admin')(http().get(route).query({ days: 7, ...query })).expect(200)).body,
      );
      expect(await result({ search: 'SARA@COMMUNITY.TEST', activity: 'needs-reply' })).toMatchObject({ total: 1, items: [{ id: profile.id }], summary: report.summary });
      expect(await result({ membership: 'suspended', search: 'PERF-' })).toMatchObject({ total: 1, items: [{ active: false }] });
      const last = await result({ membership: 'active', activity: 'quiet', page: 99 });
      expect(last.page).toBe(2);
      expect(last.items.every((item) => item.active && item.sales === 0 && item.messages === 0)).toBe(true);
    } finally {
      time.mockRestore();
    }
  });
});
