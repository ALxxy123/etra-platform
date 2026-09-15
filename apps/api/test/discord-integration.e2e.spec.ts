import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BOOTSTRAP_TOKEN,
  applyTestEnv,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  registerAndVerify,
  resetTestSchema,
  unwrap,
} from './e2e-setup';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * تكامل Discord من طرفه إلى طرفه: HTTP ← حرّاس ← خدمات ← SQL حقيقي. الشيء
 * الوحيد المُحاكى هو شبكة Discord نفسها (خادم وهمي داخل `fetchImpl`)، فيبقى
 * مُختبَراً ما يعمل في الإنتاج: الكوكي والـstate وقيود القاعدة والصلاحية.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;
if (!hasTestDatabase) {
  console.warn('[e2e] TEST_DATABASE_URL غير مضبوط — تُخطّى اختبارات تكامل Discord.');
}

const GUILD = '1430471371871223904';
const ROLE = '1549433883014201496';
const CHANNEL = '1521161140611186758';
const BOT_ID = '1549426315113791619';
const BOT_ROLE = '1549400000000000001';
const DISCORD_A = '1100000000000000001';
const DISCORD_C = '1100000000000000003';
const BOT_TOKEN = 'e2e-bot-token-must-never-leak';
const CLIENT_SECRET = 'e2e-client-secret-must-never-leak';

/** Discord وهمي بالحدّ الذي تستعمله المنصة — بقواعده الحقيقية (201/204/10007). */
class FakeDiscordServer {
  down = false;
  members = new Map<string, string[]>();
  calls: string[] = [];
  codes = new Map<string, { token: string; userId: string; username: string }>();

  handle = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const path = url.pathname.replace('/api/v10', '');
    const headers = (init?.headers ?? {}) as Record<string, string>;
    this.calls.push(`${method} ${path}`);
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (this.down) return json(503, { message: 'upstream down' });

    if (method === 'POST' && path === '/oauth2/token') {
      const code = new URLSearchParams(String(init?.body)).get('code') ?? '';
      const grant = this.codes.get(code);
      return grant
        ? json(200, { access_token: grant.token, token_type: 'Bearer', scope: 'identify guilds.join' })
        : json(400, { error: 'invalid_grant' });
    }
    if (method === 'POST' && path === '/oauth2/token/revoke') return json(200, {});
    if (method === 'GET' && path === '/users/@me') {
      if (headers.Authorization === `Bot ${BOT_TOKEN}`) return json(200, { id: BOT_ID, username: 'ETRA Platform', bot: true });
      const grant = [...this.codes.values()].find((row) => headers.Authorization === `Bearer ${row.token}`);
      return grant ? json(200, { id: grant.userId, username: grant.username, global_name: null, avatar: null }) : json(401, { code: 0 });
    }
    if (headers.Authorization !== `Bot ${BOT_TOKEN}`) return json(401, { code: 0 });

    let match = /^\/guilds\/(\d+)\/members\/(\d+)$/.exec(path);
    if (match) {
      const key = `${match[1]}:${match[2]}`;
      if (method === 'PUT') {
        const token = JSON.parse(String(init?.body)).access_token;
        const owner = [...this.codes.values()].find((row) => row.userId === match![2]);
        if (!owner || owner.token !== token) return json(403, { code: 50025 });
        if (this.members.has(key)) return new Response(null, { status: 204 });
        this.members.set(key, []);
        return json(201, { roles: [] });
      }
      const roles = match[2] === BOT_ID ? [BOT_ROLE] : this.members.get(key);
      return roles ? json(200, { roles }) : json(404, { code: 10007, message: 'Unknown Member' });
    }
    match = /^\/guilds\/(\d+)\/members\/(\d+)\/roles\/(\d+)$/.exec(path);
    if (match) {
      const roles = this.members.get(`${match[1]}:${match[2]}`);
      if (!roles) return json(404, { code: 10007 });
      if (method === 'PUT' && !roles.includes(match[3]!)) roles.push(match[3]!);
      if (method === 'DELETE' && roles.includes(match[3]!)) roles.splice(roles.indexOf(match[3]!), 1);
      return new Response(null, { status: 204 });
    }
    if (method === 'GET' && path === `/guilds/${GUILD}`) return json(200, { id: GUILD, name: 'ETRA', owner_id: '1' });
    if (method === 'GET' && path === `/guilds/${GUILD}/roles`) {
      return json(200, [
        { id: GUILD, name: '@everyone', position: 0, permissions: '1', managed: false },
        { id: ROLE, name: 'MAIA AI Bootcamp II', position: 3, permissions: '0', managed: false },
        { id: BOT_ROLE, name: 'ETRA Platform', position: 5, permissions: String(1n << 28n), managed: true },
      ]);
    }
    if (method === 'GET' && path === `/channels/${CHANNEL}`) return json(200, { id: CHANNEL, guild_id: GUILD, type: 0, name: 'live-session' });
    return json(404, { code: 0 });
  };
}

async function waitFor(check: () => Promise<boolean> | boolean, timeoutMs = 5_000) {
  const started = Date.now();
  while (!(await check())) {
    if (Date.now() - started > timeoutMs) throw new Error('انتهت مهلة الانتظار');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describeE2E('تكامل Discord (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  const discord = new FakeDiscordServer();

  let adminToken = '';
  let studentAToken = '';
  let studentBToken = '';
  let studentCToken = '';
  let studentAId = '';
  let studentBId = '';
  let courseId = '';
  let codes = new Map<string, string>();

  const auth = (req: request.Test, token: string) => req.set('Authorization', `Bearer ${token}`);
  const liveAccess = (token: string) =>
    auth(http().post(`/api/integrations/discord/bootcamps/${courseId}/live-access`), token);

  /** يمشي تدفّق OAuth كما يمشيه المتصفح: connect ← Discord ← callback بالكوكي. */
  async function connect(token: string, code: string, course: string | null = courseId) {
    const start = await auth(http().post('/api/integrations/discord/connect'), token)
      .send(course ? { courseId: course } : {})
      .expect(200);
    const cookie = start.headers['set-cookie'] as unknown as string[];
    const state = new URL(unwrap<{ url: string }>(start.body).url).searchParams.get('state')!;
    const callback = await http()
      .get('/api/integrations/discord/callback')
      .query({ code, state })
      .set('Cookie', cookie)
      .expect(302);
    return { location: callback.headers.location as string, state, cookie };
  }

  beforeAll(async () => {
    applyTestEnv();
    Object.assign(process.env, {
      DISCORD_CLIENT_ID: BOT_ID,
      DISCORD_CLIENT_SECRET: CLIENT_SECRET,
      DISCORD_BOT_TOKEN: BOT_TOKEN,
      DISCORD_GUILD_ID: GUILD,
      DISCORD_REDIRECT_URI: 'http://localhost:4000/api/integrations/discord/callback',
    });
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const { DiscordApiClient } = await import('../src/modules/discord/discord-api.client');
    app.get(DiscordApiClient).fetchImpl = discord.handle as typeof fetch;
    codes = await captureOtpCodes(app);

    const bootstrap = await http()
      .post('/api/auth/bootstrap-admin')
      .send({ fullName: 'مالك المنصة', email: 'owner@discord.test', password: 'OwnerPass123', token: BOOTSTRAP_TOKEN })
      .expect(201);
    adminToken = unwrap<{ accessToken: string }>(bootstrap.body).accessToken;

    studentAToken = await registerAndVerify(http, codes, { fullName: 'طالب قديم', email: 'a@discord.test', password: 'StudentPass123' });
    studentBToken = await registerAndVerify(http, codes, { fullName: 'غير مشترك', email: 'b@discord.test', password: 'StudentPass123' });
    studentCToken = await registerAndVerify(http, codes, { fullName: 'طالب ثالث', email: 'c@discord.test', password: 'StudentPass123' });
    const users = await prisma.user.findMany({ select: { id: true, email: true } });
    studentAId = users.find((u) => u.email === 'a@discord.test')!.id;
    studentBId = users.find((u) => u.email === 'b@discord.test')!.id;
    const studentCId = users.find((u) => u.email === 'c@discord.test')!.id;

    courseId = (
      await prisma.course.create({
        data: { title: 'MAIA AI Bootcamp II', slug: 'maia-ai-bootcamp-ii', kind: 'BOOTCAMP', status: 'PUBLISHED', price: 100 },
      })
    ).id;
    // CASE 10: تسجيل قديم على السياسة السابقة (بلا مدة ولا سجلّ Discord).
    await prisma.enrollment.create({ data: { studentId: studentAId, courseId } });
    await prisma.enrollment.create({ data: { studentId: studentCId, courseId } });

    discord.codes.set('code-a', { token: 'user-token-a', userId: DISCORD_A, username: 'student_a' });
    discord.codes.set('code-c-steals-a', { token: 'user-token-a2', userId: DISCORD_A, username: 'student_a' });
    discord.codes.set('code-c', { token: 'user-token-c', userId: DISCORD_C, username: 'student_c' });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('إعداد المعسكر للأدمن وحده، والمعرّفات تُحفظ نصوصاً حرفياً', async () => {
    const body = { enabled: true, guildId: GUILD, roleId: ROLE, liveChannelId: CHANNEL };
    await auth(http().put(`/api/integrations/discord/admin/bootcamps/${courseId}/config`), studentAToken).send(body).expect(403);
    await auth(http().put(`/api/integrations/discord/admin/bootcamps/${courseId}/config`), adminToken)
      .send({ ...body, roleId: 1549433883014201496 })
      .expect(400);

    const saved = await auth(http().put(`/api/integrations/discord/admin/bootcamps/${courseId}/config`), adminToken)
      .send(body)
      .expect(200);
    expect(unwrap<{ roleId: string }>(saved.body).roleId).toBe(ROLE);
    const row = await prisma.bootcampDiscordConfig.findUniqueOrThrow({ where: { courseId } });
    expect([row.guildId, row.roleId, row.liveChannelId]).toEqual([GUILD, ROLE, CHANNEL]);
    expect(JSON.stringify(saved.body)).not.toContain(BOT_TOKEN);
  });

  it('فحص الإعداد للأدمن يمرّ بكل البنود، وممنوع على الطالب', async () => {
    await auth(http().post(`/api/integrations/discord/admin/bootcamps/${courseId}/diagnostics`), studentAToken).send({}).expect(403);
    const res = await auth(http().post(`/api/integrations/discord/admin/bootcamps/${courseId}/diagnostics`), adminToken)
      .send({})
      .expect(200);
    const result = unwrap<{ ok: boolean; checks: Array<{ key: string; ok: boolean }> }>(res.body);
    expect(result.checks.filter((check) => !check.ok)).toEqual([]);
    expect(result.checks.map((check) => check.key)).toEqual(
      expect.arrayContaining(['bot', 'guild', 'bot_member', 'role', 'manage_roles', 'hierarchy', 'channel']),
    );
    expect(JSON.stringify(res.body)).not.toContain(BOT_TOKEN);
    expect(JSON.stringify(res.body)).not.toContain(CLIENT_SECRET);
  });

  it('CASE 1 — بلا جلسة ⇒ 401', async () => {
    await http().post(`/api/integrations/discord/bootcamps/${courseId}/live-access`).expect(401);
    await http().post('/api/integrations/discord/connect').send({}).expect(401);
  });

  it('CASE 2 — مسجّل الدخول غير مشترك ⇒ 403 برسالة عربية', async () => {
    const res = await liveAccess(studentBToken).expect(403);
    expect(JSON.stringify(res.body)).toMatch(/اشتراكاً فعّالاً/);
  });

  it('CASE 3 + 10 — طالب قديم مشترك بلا ربط ⇒ CONNECT_REQUIRED', async () => {
    const res = await liveAccess(studentAToken).expect(200);
    expect(unwrap(res.body)).toEqual({ status: 'CONNECT_REQUIRED' });
  });

  it('CASE 4 + 8 — OAuth صالح ⇒ الحساب محفوظ، انضمام للسيرفر، الدور، ولا رمز مخزَّن', async () => {
    const { location } = await connect(studentAToken, 'code-a');
    expect(location).toBe(`http://localhost:3000/student/bootcamps/${courseId}?discord=connected`);

    const account = await prisma.discordAccount.findUniqueOrThrow({ where: { userId: studentAId } });
    expect(account.discordUserId).toBe(DISCORD_A);
    expect(discord.members.get(`${GUILD}:${DISCORD_A}`)).toEqual([ROLE]);
    expect(discord.calls).toContain('POST /oauth2/token/revoke');
    const grant = await prisma.discordRoleGrant.findUniqueOrThrow({ where: { userId_courseId: { userId: studentAId, courseId } } });
    expect(grant).toMatchObject({ action: 'GRANT', status: 'SYNCED', roleId: ROLE, guildId: GUILD });
    expect(JSON.stringify(await prisma.discordAccount.findMany())).not.toContain('user-token-a');
  });

  it('CASE 5 — إعادة استعمال رابط العودة نفسه ⇒ invalid_state', async () => {
    const start = await auth(http().post('/api/integrations/discord/connect'), studentAToken).send({ courseId }).expect(200);
    const cookie = start.headers['set-cookie'] as unknown as string[];
    const state = new URL(unwrap<{ url: string }>(start.body).url).searchParams.get('state')!;
    await http().get('/api/integrations/discord/callback').query({ code: 'code-a', state }).set('Cookie', cookie).expect(302);
    const replay = await http().get('/api/integrations/discord/callback').query({ code: 'code-a', state }).set('Cookie', cookie).expect(302);
    expect(replay.headers.location).toBe('http://localhost:3000/student/profile?discord=invalid_state');

    // state صحيح من متصفح آخر (بلا الكوكي) ⇒ مرفوض أيضاً.
    const fresh = await auth(http().post('/api/integrations/discord/connect'), studentAToken).send({}).expect(200);
    const freshState = new URL(unwrap<{ url: string }>(fresh.body).url).searchParams.get('state')!;
    const noCookie = await http().get('/api/integrations/discord/callback').query({ code: 'code-a', state: freshState }).expect(302);
    expect(noCookie.headers.location).toContain('discord=invalid_state');
  });

  it('CASE 6 — الحساب نفسه لطالب ثانٍ ⇒ already_linked، والربط الأول باقٍ', async () => {
    const { location } = await connect(studentCToken, 'code-c-steals-a');
    expect(location).toContain('discord=already_linked');
    expect(await prisma.discordAccount.count({ where: { discordUserId: DISCORD_A } })).toBe(1);
    const owner = await prisma.discordAccount.findUniqueOrThrow({ where: { discordUserId: DISCORD_A } });
    expect(owner.userId).toBe(studentAId);
  });

  it('CASE 9 + 15 — مربوط وله الدور ⇒ READY بالرابط الدقيق، بلا منح مكرّر', async () => {
    discord.calls = [];
    for (let i = 0; i < 2; i += 1) {
      const res = await liveAccess(studentAToken).expect(200);
      expect(unwrap(res.body)).toEqual({
        status: 'READY',
        url: 'https://discord.com/channels/1430471371871223904/1521161140611186758',
      });
    }
    expect(discord.calls.filter((call) => call.startsWith('PUT') && call.includes('/roles/'))).toEqual([]);
    expect(await prisma.discordRoleGrant.count({ where: { userId: studentAId } })).toBe(1);
  });

  it('CASE 7 — نُزع الدور يدوياً من Discord ⇒ يُعاد عند الضغط', async () => {
    discord.members.set(`${GUILD}:${DISCORD_A}`, []);
    await liveAccess(studentAToken).expect(200);
    expect(discord.members.get(`${GUILD}:${DISCORD_A}`)).toEqual([ROLE]);
  });

  it('غادر السيرفر ⇒ RECONNECT_REQUIRED، وإعادة الربط تعيده بالدور', async () => {
    discord.members.delete(`${GUILD}:${DISCORD_A}`);
    expect(unwrap(( await liveAccess(studentAToken).expect(200)).body)).toEqual({ status: 'RECONNECT_REQUIRED' });
    const { location } = await connect(studentAToken, 'code-a');
    expect(location).toContain('discord=connected');
    expect(discord.members.get(`${GUILD}:${DISCORD_A}`)).toEqual([ROLE]);
  });

  it('غادر السيرفر ← المزامنة ← «إعادة الربط» من الملف الشخصي ⇒ يعود الدور فوراً', async () => {
    discord.members.delete(`${GUILD}:${DISCORD_A}`);
    const resync = await auth(http().post('/api/integrations/discord/account/resync'), studentAToken).expect(200);
    expect(unwrap(resync.body)).toEqual({ status: 'RECONNECT_REQUIRED' });
    const failed = await prisma.discordRoleGrant.findUniqueOrThrow({ where: { userId_courseId: { userId: studentAId, courseId } } });
    expect(failed.lastErrorCode).toBe('not_in_guild');
    expect(failed.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now() + 60 * 60 * 1000);

    const { location } = await connect(studentAToken, 'code-a', null);
    expect(location).toBe('http://localhost:3000/student/profile?discord=connected');
    expect(discord.members.get(`${GUILD}:${DISCORD_A}`)).toEqual([ROLE]);
    const restored = await prisma.discordRoleGrant.findUniqueOrThrow({ where: { userId_courseId: { userId: studentAId, courseId } } });
    expect(restored).toMatchObject({ status: 'SYNCED', nextAttemptAt: null });
  });

  it('الاستجابات لا تكشف معرّفات السيرفر أو الدور للطالب', async () => {
    const [account, status] = await Promise.all([
      auth(http().get('/api/integrations/discord/account'), studentAToken).expect(200),
      auth(http().get(`/api/integrations/discord/bootcamps/${courseId}/status`), studentAToken).expect(200),
    ]);
    const payload = JSON.stringify([account.body, status.body]);
    expect(payload).not.toContain(ROLE);
    expect(payload).not.toContain(GUILD);
    expect(unwrap(status.body)).toEqual({ enabled: true, available: true, connected: true });
  });

  it('CASE 13 — سحب الوصول (مسار الأدمن/الاسترداد القائم) ⇒ نزع الدور', async () => {
    const { EnrollmentsService } = await import('../src/modules/enrollments/enrollments.service');
    await app.get(EnrollmentsService).revokeAccess(studentAId, courseId, 'e2e');
    await waitFor(() => !(discord.members.get(`${GUILD}:${DISCORD_A}`) ?? []).includes(ROLE));
    await waitFor(async () =>
      (await prisma.discordRoleGrant.findUniqueOrThrow({ where: { userId_courseId: { userId: studentAId, courseId } } })).action === 'REVOKE',
    );
    await liveAccess(studentAToken).expect(403);
  });

  it('CASE 13 — انتهاء المدة بلا حدث ⇒ المصالحة الدورية تنزع الدور', async () => {
    const { DiscordSyncScheduler } = await import('../src/modules/discord/discord-sync.scheduler');
    const { EnrollmentsService } = await import('../src/modules/enrollments/enrollments.service');
    await app.get(EnrollmentsService).restoreAccess(studentAId, courseId);
    await waitFor(() => (discord.members.get(`${GUILD}:${DISCORD_A}`) ?? []).includes(ROLE));

    await prisma.enrollment.update({
      where: { studentId_courseId: { studentId: studentAId, courseId } },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    await app.get(DiscordSyncScheduler).reconcileAll();
    expect(discord.members.get(`${GUILD}:${DISCORD_A}`)).toEqual([]);
  });

  it('CASE 14 — Discord معطّل كلياً لا يكسر تفعيل التسجيل بعد الدفع، والفشل يظهر للإدارة', async () => {
    await prisma.discordAccount.create({
      data: { userId: studentBId, discordUserId: '1100000000000000002', username: 'student_b' },
    });
    discord.down = true;
    const { EnrollmentsService } = await import('../src/modules/enrollments/enrollments.service');
    const enrollment = await app.get(EnrollmentsService).enrollAfterPayment(studentBId, courseId);
    expect(enrollment.status).toBe('ACTIVE');

    await waitFor(async () => (await prisma.discordRoleGrant.count({ where: { userId: studentBId, status: 'FAILED' } })) === 1);
    const failures = await auth(http().get('/api/integrations/discord/admin/sync-failures'), adminToken).expect(200);
    const rows = unwrap<Array<{ student: { id: string }; errorCode: string; errorLabel: string }>>(failures.body);
    expect(rows).toEqual([expect.objectContaining({ student: expect.objectContaining({ id: studentBId }), errorCode: 'unavailable' })]);
    await auth(http().get('/api/integrations/discord/admin/sync-failures'), studentBToken).expect(403);

    const blocked = await liveAccess(studentBToken).expect(503);
    expect(JSON.stringify(blocked.body)).not.toMatch(/upstream|503 |Discord API/);

    // عاد Discord: إعادة المحاولة من لوحة الأدمن تُصلحها.
    discord.down = false;
    discord.members.set(`${GUILD}:1100000000000000002`, []);
    await auth(http().post('/api/integrations/discord/admin/sync-failures/retry'), adminToken).expect(200);
    expect(discord.members.get(`${GUILD}:1100000000000000002`)).toEqual([ROLE]);
  });

  it('إيقاف الحساب من الأدمن ⇒ نزع الدور ورفض البث، والإعادة تعيده', async () => {
    const roles = () => discord.members.get(`${GUILD}:1100000000000000002`) ?? [];
    expect(roles()).toEqual([ROLE]);

    await auth(http().patch(`/api/users/${studentBId}/status`), adminToken).send({ status: 'SUSPENDED' }).expect(200);
    await waitFor(() => !roles().includes(ROLE));
    // الإيقاف يُنهي الجلسة نفسها، فلا يصل الموقوف إلى مسار البث أصلاً.
    await liveAccess(studentBToken).expect(401);

    // المصالحة الدورية لا تعيده ما دام موقوفاً.
    const { DiscordSyncScheduler } = await import('../src/modules/discord/discord-sync.scheduler');
    await app.get(DiscordSyncScheduler).reconcileAll();
    expect(roles()).toEqual([]);

    await auth(http().patch(`/api/users/${studentBId}/status`), adminToken).send({ status: 'ACTIVE' }).expect(200);
    await waitFor(() => roles().includes(ROLE));

    // جلسة جديدة بعد الإعادة (قد يُطلب رمز الدخول).
    const login = await http().post('/api/auth/login').send({ email: 'b@discord.test', password: 'StudentPass123' }).expect(200);
    const body = unwrap<{ accessToken?: string; requiresOtp?: boolean; purpose?: string }>(login.body);
    studentBToken = body.accessToken
      ?? unwrap<{ accessToken: string }>(
        (await http().post('/api/auth/verify-otp').send({ email: 'b@discord.test', code: codes.get('b@discord.test'), purpose: body.purpose }).expect(200)).body,
      ).accessToken;
    await liveAccess(studentBToken).expect(200);
  });

  it('إلغاء الربط ينزع الدور أولاً ثم يحذف الحساب', async () => {
    const res = await auth(http().delete('/api/integrations/discord/account'), studentBToken).expect(200);
    expect(unwrap(res.body)).toEqual({ connected: false });
    expect(discord.members.get(`${GUILD}:1100000000000000002`)).toEqual([]);
    expect(await prisma.discordAccount.findUnique({ where: { userId: studentBId } })).toBeNull();
  });
});
