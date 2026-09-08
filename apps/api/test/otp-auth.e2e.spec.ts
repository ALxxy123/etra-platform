import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyTestEnv,
  BOOTSTRAP_TOKEN,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
  unwrap,
} from './e2e-setup';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { MailService } from '../src/modules/mail/mail.service';
import { SettingsService } from '../src/modules/settings/settings.service';

/**
 * المصادقة برمز بريد لمرة واحدة، على قاعدة وتطبيق حقيقيين.
 * الرمز نفسه يُلتقط من رسالة البريد (MailService مُعترَض) — لا نقرأه من
 * القاعدة، لأن المخزَّن بصمة لا نصّ، وهذا جزء مما نختبره.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('المصادقة برمز التحقق (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  /** آخر رمز أُرسل فعلاً بالبريد، مفهرساً بالمستقبِل. */
  const codes = new Map<string, string>();

  let adminToken: string;
  let adminId: string;

  const student = {
    fullName: 'طالب الرمز',
    email: 'otp@ops.test',
    password: 'OtpPass123',
  };

  /** دخول جديد للطالب يعيد رمز الدخول الطازج من البريد المُعترَض. */
  async function freshLoginCode(): Promise<string> {
    codes.delete(student.email);
    await http()
      .post('/api/auth/login')
      .send({ email: student.email, password: student.password })
      .expect(200);
    const code = codes.get(student.email);
    if (!code) throw new Error('لم يصل رمز دخول للطالب');
    return code;
  }

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());

    // اعتراض البريد: نلتقط الرمز من نص الرسالة كما يراه المستخدم
    vi.spyOn(app.get(MailService), 'send').mockImplementation(
      async (message: { to: string; text: string }) => {
        const match = /(\d{6})/.exec(message.text);
        if (match?.[1]) codes.set(message.to, match[1]);
        return true;
      },
    );
    vi.spyOn(app.get(MailService), 'isConfigured', 'get').mockReturnValue(true);

    // أدمن المنصة — هو وحده من يملك منح إعفاء رمز الدخول
    const admin = await http()
      .post('/api/auth/bootstrap-admin')
      .send({
        fullName: 'مالك المنصة',
        email: 'owner@otp.test',
        password: 'OwnerPass123',
        token: BOOTSTRAP_TOKEN,
      })
      .expect(201);
    const session = unwrap<{
      accessToken: string;
      user: { id: string };
    }>(admin.body);
    adminToken = session.accessToken;
    adminId = session.user.id;
  }, 120_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  // ──────────────────────────────── التسجيل ────────────────────────────────

  it('التسجيل لا يمنح جلسة ويترك الحساب معلّقاً حتى التحقق', async () => {
    const res = await http()
      .post('/api/auth/register')
      .send(student)
      .expect(201);

    const body = unwrap<{
      requiresOtp: boolean;
      purpose: string;
      emailSent: boolean;
    }>(res.body);
    expect(body).toMatchObject({
      requiresOtp: true,
      purpose: 'REGISTER',
      emailSent: true,
    });
    expect(JSON.stringify(res.body)).not.toContain('accessToken');

    const user = await prisma.user.findUniqueOrThrow({
      where: { email: student.email },
    });
    expect(user.status).toBe('PENDING');
    expect(user.emailVerifiedAt).toBeNull();

    // الرمز وصل بالبريد ولا يُخزَّن نصاً في القاعدة
    const code = codes.get(student.email);
    expect(code).toMatch(/^\d{6}$/);
    const otp = await prisma.emailOtp.findFirstOrThrow({
      where: { userId: user.id },
    });
    expect(otp.codeHash).not.toContain(code!);
  });

  it('رمز خاطئ يُرفض ويزيد عدّاد المحاولات', async () => {
    const res = await http()
      .post('/api/auth/verify-otp')
      .send({ email: student.email, code: '000000', purpose: 'REGISTER' })
      .expect(400);
    expect(JSON.stringify(res.body)).toContain('غير صحيح');

    const otp = await prisma.emailOtp.findFirstOrThrow({
      where: { consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    expect(otp.attempts).toBeGreaterThan(0);
  });

  it('الرمز الصحيح يفعّل الحساب ويمنح الجلسة', async () => {
    const code = codes.get(student.email)!;
    const res = await http()
      .post('/api/auth/verify-otp')
      .send({ email: student.email, code, purpose: 'REGISTER' })
      .expect(200);

    const session = unwrap<{ accessToken: string; user: { email: string } }>(
      res.body,
    );
    expect(session.accessToken.length).toBeGreaterThan(20);
    expect(session.user.email).toBe(student.email);

    const user = await prisma.user.findUniqueOrThrow({
      where: { email: student.email },
    });
    expect(user.status).toBe('ACTIVE');
    expect(user.emailVerifiedAt).not.toBeNull();
  });

  it('لا يُقبل نفس الرمز مرتين', async () => {
    const code = codes.get(student.email)!;
    await http()
      .post('/api/auth/verify-otp')
      .send({ email: student.email, code, purpose: 'REGISTER' })
      .expect(400);
  });

  // ───────────────────────────── الدخول بخطوتين ─────────────────────────────

  it('الدخول بكلمة مرور صحيحة يطلب رمزاً ولا يمنح جلسة', async () => {
    // الإعداد الافتراضي: auth.requireLoginOtp = true
    codes.delete(student.email);

    const res = await http()
      .post('/api/auth/login')
      .send({ email: student.email, password: student.password })
      .expect(200);

    expect(
      unwrap<{ requiresOtp: boolean; purpose: string }>(res.body),
    ).toMatchObject({
      requiresOtp: true,
      purpose: 'LOGIN',
    });
    expect(JSON.stringify(res.body)).not.toContain('accessToken');
    expect(codes.get(student.email)).toMatch(/^\d{6}$/);
  });

  it('رمز التسجيل لا يصلح لتسجيل الدخول (فصل الأغراض)', async () => {
    await http()
      .post('/api/auth/verify-otp')
      .send({
        email: student.email,
        code: codes.get(student.email)!,
        purpose: 'REGISTER',
      })
      .expect(400);
  });

  it('رمز الدخول الصحيح يمنح الجلسة', async () => {
    const res = await http()
      .post('/api/auth/verify-otp')
      .send({
        email: student.email,
        code: codes.get(student.email)!,
        purpose: 'LOGIN',
      })
      .expect(200);
    expect(
      unwrap<{ accessToken: string }>(res.body).accessToken.length,
    ).toBeGreaterThan(20);
  });

  // ─────────────────── إعفاء حساب بعينه من رمز الدخول ───────────────────

  it('غير الأدمن لا يعفي حساباً من رمز الدخول', async () => {
    // الطالب نفسه أولى من يحاول إعفاء نفسه — وهو أخطر من يستطيع
    const target = await prisma.user.findUniqueOrThrow({
      where: { email: student.email },
    });
    const login = await http()
      .post('/api/auth/verify-otp')
      .send({
        email: student.email,
        code: await freshLoginCode(),
        purpose: 'LOGIN',
      })
      .expect(200);
    const studentToken = unwrap<{ accessToken: string }>(
      login.body,
    ).accessToken;

    await http()
      .patch(`/api/users/${target.id}/login-otp-exempt`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ exempt: true })
      .expect(403);

    // وبلا مصادقة أصلاً
    await http()
      .patch(`/api/users/${target.id}/login-otp-exempt`)
      .send({ exempt: true })
      .expect(401);

    const after = await prisma.user.findUniqueOrThrow({
      where: { id: target.id },
    });
    expect(after.loginOtpExemptAt).toBeNull();
  });

  it('الأدمن يعفي حساباً فيدخل بلا رمز، ويُسجَّل مانح الإعفاء', async () => {
    const target = await prisma.user.findUniqueOrThrow({
      where: { email: student.email },
    });

    await http()
      .patch(`/api/users/${target.id}/login-otp-exempt`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ exempt: true })
      .expect(200);

    const exempted = await prisma.user.findUniqueOrThrow({
      where: { id: target.id },
    });
    expect(exempted.loginOtpExemptAt).not.toBeNull();
    expect(exempted.loginOtpExemptById).toBe(adminId);

    // الإعداد العام ما زال مفعّلاً — الإعفاء استثناء منه لا تابع له
    expect(await app.get(SettingsService).get('auth.requireLoginOtp')).toBe(
      true,
    );

    codes.delete(student.email);
    const res = await http()
      .post('/api/auth/login')
      .send({ email: student.email, password: student.password })
      .expect(200);

    expect(
      unwrap<{ accessToken: string }>(res.body).accessToken.length,
    ).toBeGreaterThan(20);
    // ولا رسالة أُرسلت: الإعفاء يمنع إصدار الرمز أصلاً لا يتجاوز التحقق منه
    expect(codes.get(student.email)).toBeUndefined();
  });

  it('سحب الإعفاء يعيد الرمز ويُبطل الجلسات القائمة', async () => {
    const previousLogin = await http()
      .post('/api/auth/login')
      .send({ email: student.email, password: student.password })
      .expect(200);
    const previousAccess = unwrap<{ accessToken: string }>(
      previousLogin.body,
    ).accessToken;
    await http()
      .get('/api/users/me')
      .set('Authorization', `Bearer ${previousAccess}`)
      .expect(200);

    const target = await prisma.user.findUniqueOrThrow({
      where: { email: student.email },
    });

    await http()
      .patch(`/api/users/${target.id}/login-otp-exempt`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ exempt: false })
      .expect(200);

    const revoked = await prisma.user.findUniqueOrThrow({
      where: { id: target.id },
    });
    expect(revoked.loginOtpExemptAt).toBeNull();
    expect(revoked.loginOtpExemptById).toBeNull();

    // الجلسة التي أُنشئت تحت الإعفاء لا تبقى حيّة بعد سحبه
    const live = await prisma.refreshToken.count({
      where: { userId: target.id, revokedAt: null },
    });
    expect(live).toBe(0);
    await http()
      .get('/api/users/me')
      .set('Authorization', `Bearer ${previousAccess}`)
      .expect(401);

    codes.delete(student.email);
    const res = await http()
      .post('/api/auth/login')
      .send({ email: student.email, password: student.password })
      .expect(200);
    expect(unwrap<{ requiresOtp: boolean }>(res.body).requiresOtp).toBe(true);

    // نستهلك الرمز: رمزٌ حيّ متروك يُبقي تهدئة الدقيقتين مفعّلة، فيردّ اختبار
    // «إعادة الإرسال» التالي بـ429 بدل 200 لسببٍ لا علاقة له به.
    await http()
      .post('/api/auth/verify-otp')
      .send({
        email: student.email,
        code: codes.get(student.email)!,
        purpose: 'LOGIN',
      })
      .expect(200);
  });

  it('الإعفاء لا يمسّ رمز التسجيل: البريد يثبت ملكيته مرّة أولى', async () => {
    // حسابٌ جديد مُعفى منذ لحظته — لو تجاوز الإعفاءُ رمزَ التسجيل لأمكن
    // تفعيل حساب ببريدٍ لا يملكه صاحبه
    const newcomer = {
      fullName: 'وافد مُعفى',
      email: 'exempt-newcomer@ops.test',
      password: 'NewcomerPass123',
    };
    await http().post('/api/auth/register').send(newcomer).expect(201);
    const created = await prisma.user.update({
      where: { email: newcomer.email },
      data: { loginOtpExemptAt: new Date(), loginOtpExemptById: adminId },
    });

    // رمز التسجيل الذي أُرسل قبل ثوانٍ ما زال حيّاً، فالدخول التالي يصطدم
    // بتهدئة الدقيقتين (429) قبل أن يصل إلى ما نختبره. نستهلكه أوّلاً.
    await prisma.emailOtp.updateMany({
      where: { userId: created.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });

    // الحساب ما زال PENDING، فالدخول يردّه إلى رمز التسجيل لا إلى جلسة
    const res = await http()
      .post('/api/auth/login')
      .send({ email: newcomer.email, password: newcomer.password })
      .expect(200);
    expect(
      unwrap<{ requiresOtp: boolean; purpose: string }>(res.body),
    ).toMatchObject({
      requiresOtp: true,
      purpose: 'REGISTER',
    });
    expect(JSON.stringify(res.body)).not.toContain('accessToken');
  });

  it('تعطيل الإعداد يعيد الدخول لخطوة واحدة', async () => {
    await app.get(SettingsService).update({ 'auth.requireLoginOtp': false });

    const res = await http()
      .post('/api/auth/login')
      .send({ email: student.email, password: student.password })
      .expect(200);
    expect(
      unwrap<{ accessToken: string }>(res.body).accessToken.length,
    ).toBeGreaterThan(20);
  });

  // ─────────────────────────────── الحماية ───────────────────────────────

  it('إعادة الإرسال لبريد غير موجود ترد نفس الرد ولا تكشف المسجّلين', async () => {
    const known = await http()
      .post('/api/auth/resend-otp')
      .send({ email: student.email, purpose: 'LOGIN' })
      .expect(200);
    const unknown = await http()
      .post('/api/auth/resend-otp')
      .send({ email: 'nobody@ops.test', purpose: 'LOGIN' })
      .expect(200);

    expect(unwrap<{ requiresOtp: boolean }>(known.body).requiresOtp).toBe(true);
    expect(unwrap<{ requiresOtp: boolean }>(unknown.body).requiresOtp).toBe(
      true,
    );
  });

  it('طلب رمز جديد قبل انقضاء التهدئة يُرفض بـ429', async () => {
    const res = await http()
      .post('/api/auth/resend-otp')
      .send({ email: student.email, purpose: 'LOGIN' })
      .expect(429);
    expect(JSON.stringify(res.body)).toContain('انتظر');
  });

  it('a renewal racing with exemption revocation cannot create a usable session', async () => {
    const { TokensService } =
      await import('../src/modules/auth/tokens.service');
    const { UsersService } = await import('../src/modules/users/users.service');
    const tokens = app.get(TokensService);
    const target = await prisma.user.findUniqueOrThrow({
      where: { email: student.email },
    });
    const raw = await tokens.issueRefreshToken(
      target.id,
      undefined,
      target.sessionVersion,
    );
    let release!: () => void;
    let reached!: () => void;
    const waiting = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const issue = tokens.issueRefreshToken.bind(tokens);
    const spy = vi
      .spyOn(tokens, 'issueRefreshToken')
      .mockImplementationOnce(async (...args) => {
        reached();
        await gate;
        return issue(...args);
      });
    const renewal = tokens.rotateRefreshToken(raw).then(
      () => 'accepted',
      () => 'rejected',
    );
    try {
      await waiting;
      await app.get(UsersService).setLoginOtpExempt(target.id, false, adminId);
    } finally {
      release();
    }
    expect(await renewal).toBe('rejected');
    spy.mockRestore();
    expect(
      await prisma.refreshToken.count({
        where: { userId: target.id, revokedAt: null },
      }),
    ).toBe(0);
  });
});
