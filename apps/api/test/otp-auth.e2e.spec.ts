import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyTestEnv,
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

  const student = {
    fullName: 'طالب الرمز',
    email: 'otp@ops.test',
    password: 'OtpPass123',
  };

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

    const body = unwrap<{ requiresOtp: boolean; purpose: string; emailSent: boolean }>(
      res.body,
    );
    expect(body).toMatchObject({ requiresOtp: true, purpose: 'REGISTER', emailSent: true });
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

    expect(unwrap<{ requiresOtp: boolean; purpose: string }>(res.body)).toMatchObject({
      requiresOtp: true,
      purpose: 'LOGIN',
    });
    expect(JSON.stringify(res.body)).not.toContain('accessToken');
    expect(codes.get(student.email)).toMatch(/^\d{6}$/);
  });

  it('رمز التسجيل لا يصلح لتسجيل الدخول (فصل الأغراض)', async () => {
    await http()
      .post('/api/auth/verify-otp')
      .send({ email: student.email, code: codes.get(student.email)!, purpose: 'REGISTER' })
      .expect(400);
  });

  it('رمز الدخول الصحيح يمنح الجلسة', async () => {
    const res = await http()
      .post('/api/auth/verify-otp')
      .send({ email: student.email, code: codes.get(student.email)!, purpose: 'LOGIN' })
      .expect(200);
    expect(unwrap<{ accessToken: string }>(res.body).accessToken.length).toBeGreaterThan(20);
  });

  it('تعطيل الإعداد يعيد الدخول لخطوة واحدة', async () => {
    await app.get(SettingsService).update({ 'auth.requireLoginOtp': false });

    const res = await http()
      .post('/api/auth/login')
      .send({ email: student.email, password: student.password })
      .expect(200);
    expect(unwrap<{ accessToken: string }>(res.body).accessToken.length).toBeGreaterThan(20);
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
    expect(unwrap<{ requiresOtp: boolean }>(unknown.body).requiresOtp).toBe(true);
  });

  it('طلب رمز جديد قبل انقضاء التهدئة يُرفض بـ429', async () => {
    const res = await http()
      .post('/api/auth/resend-otp')
      .send({ email: student.email, purpose: 'LOGIN' })
      .expect(429);
    expect(JSON.stringify(res.body)).toContain('انتظر');
  });
});
