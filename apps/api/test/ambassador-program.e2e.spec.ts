import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
import { AmbassadorsService } from '../src/modules/ambassadors/ambassadors.service';

/**
 * برنامج السفراء من أوله لآخره على قاعدة حقيقية:
 * طلب انضمام ← قبول ← شراء عبر الرابط (webhook موقّع) ← استرداد يُخرج العملية
 * ← احتساب الشهر بالشريحة ← بيانات بنكية ← طلب صرف ← تحويل بمرجع.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('برنامج السفراء (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let codes: Awaited<ReturnType<typeof captureOtpCodes>>;

  let adminToken = '';
  let ambassadorToken = '';
  let ambassadorUserId = '';
  let code = '';
  let courseId = '';
  let ineligibleCourseId = '';
  const buyerTokens: string[] = [];
  const links: string[] = [];

  const as = (token: string) => (req: request.Test) =>
    req.set('Authorization', `Bearer ${token}`);

  /** إجابات نموذج طلب الانضمام الكاملة — يُعدَّل منها ما يخصّ الحالة. */
  const answers = (overrides: Record<string, unknown> = {}) => ({
    fullName: 'متقدّم للبرنامج',
    phone: '0551234567',
    city: 'الرياض',
    isAdult: true,
    occupation: 'UNI_STUDENT',
    topics: ['WEB', 'CAREER'],
    platforms: ['X', 'DISCORD'],
    primaryLink: 'https://x.com/etra_ambassador',
    followersRange: 'R2K_10K',
    audienceTypes: ['UNIVERSITY'],
    etraRelation: 'FOLLOWER',
    hasPriorExperience: false,
    promotionPlan: 'أنشر سلسلة أسبوعية عن تعلّم البرمجة على X وأشارك رابط المعسكر المناسب في ديسكورد الجامعة.',
    monthlyGoal: 'G5_9',
    weeklyHours: 'H3_5',
    motivation: 'أحب مساعدة زملائي على اختيار طريق تعلّم واضح وعملي في التقنية.',
    agreedTerms: true,
    agreedHonesty: true,
    ...overrides,
  });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes('/payment_links')) {
        const id = `sp_amb_${links.length + 1}`;
        links.push(id);
        return Response.json({ id, url: `https://streampay.test/s/${id}` });
      }
      if (url.includes('/products')) return Response.json({ id: `prod_${links.length}` });
      return Response.json({});
    });
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    codes = await captureOtpCodes(app);

    const boot = await http()
      .post('/api/auth/bootstrap-admin')
      .send({
        fullName: 'مالك المنصة',
        email: 'owner@amb.test',
        password: 'OwnerPass123',
        token: BOOTSTRAP_TOKEN,
      })
      .expect(201);
    adminToken = unwrap<{ accessToken: string }>(boot.body).accessToken;

    ambassadorToken = await registerAndVerify(http, codes, {
      fullName: 'سارة السفيرة',
      email: 'sara@amb.test',
      password: 'SaraPass123',
    });
    ambassadorUserId = (
      await prisma.user.findUniqueOrThrow({ where: { email: 'sara@amb.test' } })
    ).id;
    for (let i = 1; i <= 7; i++) {
      buyerTokens.push(
        await registerAndVerify(http, codes, {
          fullName: `مشترٍ رقم ${i}`,
          email: `buyer${i}@amb.test`,
          password: `BuyerPass12${i}`,
        }),
      );
    }

    const course = await as(adminToken)(http().post('/api/courses'))
      .send({ title: 'معسكر مؤهَّل', slug: 'amb-eligible', price: 400, isFree: false, status: 'PUBLISHED' })
      .expect(201);
    courseId = unwrap<{ id: string }>(course.body).id;
    const other = await as(adminToken)(http().post('/api/courses'))
      .send({ title: 'معسكر غير مؤهَّل', slug: 'amb-ineligible', price: 300, isFree: false, status: 'PUBLISHED' })
      .expect(201);
    ineligibleCourseId = unwrap<{ id: string }>(other.body).id;
    await prisma.course.update({
      where: { id: ineligibleCourseId },
      data: { ambassadorEligible: false },
    });
  }, 180_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  async function buy(token: string, course: string, ambassadorCode?: string) {
    const res = await as(token)(http().post('/api/payments/course'))
      .send({ courseId: course, ...(ambassadorCode ? { ambassadorCode } : {}) })
      .expect(201);
    return unwrap<{ payment: { id: string; amount: string } }>(res.body).payment;
  }

  async function event(paymentId: string, type: string, amount: number) {
    const { moyasarPaymentId } = await prisma.payment.findUniqueOrThrow({
      where: { id: paymentId },
    });
    const body = JSON.stringify({
      event_type: type,
      data: {
        payment: { id: moyasarPaymentId, amount },
        currency: 'SAR',
        metadata: { paymentId },
      },
    });
    await http()
      .post('/api/payments/webhook')
      .set('x-webhook-signature', signWebhook(body))
      .set('Content-Type', 'application/json')
      .send(body)
      .expect(200);
  }

  it('يعرض شروط البرنامج للزائر بلا تسجيل دخول', async () => {
    const res = await http().get('/api/ambassador-program').expect(200);
    expect(unwrap(res.body)).toMatchObject({
      open: true,
      minPayout: 100,
      tiers: [
        { minSales: 5, amount: 75 },
        { minSales: 10, amount: 150 },
        { minSales: 20, amount: 300 },
        { minSales: 30, amount: 450 },
      ],
    });
  });

  it('طلب الانضمام يراجعه الأدمن، والقبول يُبقي دور الطالب ويمنحه رمزاً', async () => {
    await as(ambassadorToken)(http().get('/api/ambassadors/dashboard')).expect(403);
    const application = await as(ambassadorToken)(http().post('/api/ambassadors/applications'))
      .send(answers({ fullName: 'سارة السفيرة' }))
      .expect(201);
    const applicationId = unwrap<{ id: string }>(application.body).id;
    await as(ambassadorToken)(http().post('/api/ambassadors/applications'))
      .send(answers({ fullName: 'سارة السفيرة' }))
      .expect(409);

    await as(buyerTokens[0]!)(http().get('/api/ambassadors/admin/applications')).expect(403);
    const list = await as(adminToken)(http().get('/api/ambassadors/admin/applications?status=PENDING')).expect(200);
    const rows = unwrap<Array<{ id: string; email: string; platforms: string[]; user: { role: string } | null }>>(list.body);
    expect(rows.map((a) => a.id)).toEqual([applicationId]);
    expect(rows[0]).toMatchObject({ email: 'sara@amb.test', platforms: ['X', 'DISCORD'], user: { role: 'STUDENT' } });

    await as(adminToken)(http().patch(`/api/ambassadors/admin/applications/${applicationId}`))
      .send({ decision: 'REJECTED' })
      .expect(400);
    await as(adminToken)(http().patch(`/api/ambassadors/admin/applications/${applicationId}`))
      .send({ decision: 'APPROVED' })
      .expect(200);

    const me = unwrap<{ isAmbassador: boolean; code: string }>(
      (await as(ambassadorToken)(http().get('/api/ambassadors/me')).expect(200)).body,
    );
    expect(me.isAmbassador).toBe(true);
    expect(me.code).toMatch(/^ETRA[0-9A-F]{6}$/);
    code = me.code;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: ambassadorUserId } });
    expect(user.role).toBe('STUDENT');
  });

  it('النموذج العام: زائر بلا حساب، يُفرز ويُقبل فيُنشأ له حساب ويصله رابط كلمة المرور', async () => {
    const res = await http()
      .post('/api/ambassador-program/applications')
      .send(answers({ fullName: 'نورة الزائرة', email: 'Noura@Guest.test' }))
      .expect(201);
    const id = unwrap<{ id: string }>(res.body).id;
    // طلب ناقص يُرفض بأسبابه
    await http()
      .post('/api/ambassador-program/applications')
      .send(answers({ email: 'minor@guest.test', isAdult: false }))
      .expect(400);
    await http()
      .post('/api/ambassador-program/applications')
      .send(answers({ fullName: 'نورة الزائرة', email: 'noura@guest.test' }))
      .expect(409);

    const listed = unwrap<Array<{ id: string; email: string; user: unknown }>>(
      (await as(adminToken)(http().get('/api/ambassadors/admin/applications?status=PENDING')).expect(200)).body,
    ).find((a) => a.id === id)!;
    expect(listed).toMatchObject({ email: 'noura@guest.test', user: null });

    await as(adminToken)(http().patch(`/api/ambassadors/admin/applications/${id}/triage`))
      .send({ shortlisted: true, rating: 4, internalNote: 'جمهور جامعي ممتاز' })
      .expect(200);
    await as(adminToken)(http().patch(`/api/ambassadors/admin/applications/${id}/triage`))
      .send({ rating: 9 })
      .expect(400);
    expect(await prisma.ambassadorApplication.findUniqueOrThrow({ where: { id } })).toMatchObject({
      shortlisted: true,
      rating: 4,
      internalNote: 'جمهور جامعي ممتاز',
    });

    const { MailService } = await import('../src/modules/mail/mail.service');
    const send = vi.mocked(app.get(MailService).send);
    send.mockClear();
    await as(adminToken)(http().patch(`/api/ambassadors/admin/applications/${id}`))
      .send({ decision: 'APPROVED' })
      .expect(200);
    const created = await prisma.user.findUniqueOrThrow({
      where: { email: 'noura@guest.test' },
      include: { ambassadorProfile: true },
    });
    expect(created).toMatchObject({ role: 'STUDENT', status: 'ACTIVE', passwordHash: null });
    expect(created.ambassadorProfile?.code).toMatch(/^ETRA/);
    const mail = send.mock.calls.map(([m]) => m as { to: string; subject: string; text: string });
    const welcome = mail.find((m) => m.subject.includes('سفيراً'));
    expect(welcome?.to).toBe('noura@guest.test');
    expect(welcome?.text).toMatch(/reset-password\?token=/);
  });

  it('طلب عام ببريد حساب قائم يُربط به عند القبول، والاعتذار يصل ببريد وسببه', async () => {
    const existing = await prisma.user.findUniqueOrThrow({ where: { email: 'buyer3@amb.test' } });
    const res = await http()
      .post('/api/ambassador-program/applications')
      .send(answers({ fullName: 'مشترٍ رقم 3', email: 'BUYER3@amb.test' }))
      .expect(201);
    const id = unwrap<{ id: string }>(res.body).id;
    expect((await prisma.ambassadorApplication.findUniqueOrThrow({ where: { id } })).userId).toBe(existing.id);
    // يرى حالة طلبه من حسابه
    const me = unwrap<{ application: { status: string } }>(
      (await as(buyerTokens[2]!)(http().get('/api/ambassadors/me')).expect(200)).body,
    );
    expect(me.application.status).toBe('PENDING');

    const { MailService } = await import('../src/modules/mail/mail.service');
    const send = vi.mocked(app.get(MailService).send);
    send.mockClear();
    await as(adminToken)(http().patch(`/api/ambassadors/admin/applications/${id}`))
      .send({ decision: 'REJECTED', note: 'نحتاج جمهوراً أكبر في المجال التقني' })
      .expect(200);
    const rejection = send.mock.calls.map(([m]) => m as { to: string; text: string }).find((m) => m.to === 'buyer3@amb.test');
    expect(rejection?.text).toContain('نحتاج جمهوراً أكبر');
    expect(await prisma.ambassadorProfile.count({ where: { userId: existing.id } })).toBe(0);
  });

  it('إغلاق البوّابة من الإعدادات يرفض أي طلب جديد، وفتحها يعيده', async () => {
    await as(adminToken)(http().patch('/api/settings/admin'))
      .send({ 'registration.ambassadorOpen': false, 'registration.ambassadorClosedNote': 'نفتح الدفعة القادمة قريباً' })
      .expect(200);
    const pub = unwrap<Record<string, unknown>>((await http().get('/api/settings/public').expect(200)).body);
    expect(pub).toMatchObject({ 'registration.ambassadorOpen': false, 'registration.ambassadorClosedNote': 'نفتح الدفعة القادمة قريباً' });
    expect(unwrap<{ open: boolean }>((await http().get('/api/ambassador-program').expect(200)).body).open).toBe(false);
    await http()
      .post('/api/ambassador-program/applications')
      .send(answers({ email: 'late@guest.test' }))
      .expect(403);
    await as(buyerTokens[4]!)(http().post('/api/ambassadors/applications')).send(answers()).expect(403);
    await as(adminToken)(http().patch('/api/settings/admin'))
      .send({ 'registration.ambassadorOpen': true })
      .expect(200);
    // المسار العام مقيّد بخمسة طلبات كل خمس دقائق — والاختبار استنفدها عمداً.
    await http()
      .post('/api/ambassador-program/applications')
      .send(answers({ email: 'spam@guest.test' }))
      .expect(429);
    await as(buyerTokens[4]!)(http().post('/api/ambassadors/applications')).send(answers()).expect(201);
  });

  it('يربط الشراء بالسفير بشروطه: لا لنفسه، ولا لمنتج غير مؤهَّل، والرمز بأي حالة أحرف', async () => {
    const own = await buy(ambassadorToken, courseId, code);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: own.id } })).ambassadorCode).toBeNull();

    const ineligible = await buy(buyerTokens[6]!, ineligibleCourseId, code);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: ineligible.id } })).ambassadorCode).toBeNull();

    const bogus = await buy(buyerTokens[6]!, courseId, 'NOTACODE1');
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: bogus.id } })).ambassadorCode).toBeNull();

    for (const token of buyerTokens.slice(0, 6)) {
      const payment = await buy(token, courseId, code.toLowerCase());
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).ambassadorCode).toBe(code);
      await event(payment.id, 'PAYMENT_SUCCEEDED', 400);
      // إعادة الحدث نفسه لا تضاعف العدّ
      await event(payment.id, 'PAYMENT_SUCCEEDED', 400);
    }
    expect(await prisma.ambassadorSale.count({ where: { status: 'ACTIVE' } })).toBe(6);
  });

  it('الاسترداد يُخرج العملية من العدّ، ولوحة السفير تعرض الشريحة والتالية', async () => {
    const sale = await prisma.ambassadorSale.findFirstOrThrow({ orderBy: { paidAt: 'desc' } });
    await event(sale.paymentId, 'PAYMENT_REFUNDED', 400);
    expect((await prisma.ambassadorSale.findUniqueOrThrow({ where: { id: sale.id } })).status).toBe('VOIDED');

    const dash = unwrap<{
      currentPeriod: { qualifiedSales: number; tierAmount: number; nextTier: { remaining: number; amount: number } };
      balance: { available: number };
    }>((await as(ambassadorToken)(http().get('/api/ambassadors/dashboard')).expect(200)).body);
    expect(dash.currentPeriod).toMatchObject({
      qualifiedSales: 5,
      tierAmount: 75,
      nextTier: { remaining: 5, amount: 150 },
    });
    // الشهر لم ينتهِ ومهلته لم تنقضِ — لا شيء قابل للصرف بعد
    expect(dash.balance.available).toBe(0);

    const sales = unwrap<Array<{ buyer: string; status: string }>>(
      (await as(ambassadorToken)(http().get('/api/ambassadors/sales')).expect(200)).body,
    );
    expect(sales).toHaveLength(6);
    // اسم المشتري مقنّع — لا بريد ولا اسم كامل
    expect(sales[0]!.buyer).toMatch(/^مشترٍ \S\.$/);
    expect(JSON.stringify(sales)).not.toContain('@amb.test');
  });

  it('يحتسب الشهر بعد انقضاء مهلة الاسترداد مرة واحدة فقط', async () => {
    // نقل العمليات إلى شهر مضى (منتصفه) ليصبح مستحقاً
    const past = new Date();
    past.setUTCMonth(past.getUTCMonth() - 2, 15);
    await prisma.ambassadorSale.updateMany({ data: { paidAt: past } });
    const service = app.get(AmbassadorsService);
    expect(await service.finalizeSettledPeriods()).toBe(1);
    expect(await service.finalizeSettledPeriods()).toBe(0);
    const earnings = await prisma.ambassadorEarning.findMany();
    expect(earnings).toHaveLength(1);
    expect(earnings[0]).toMatchObject({ qualifiedSales: 5 });
    expect(Number(earnings[0]!.amount)).toBe(75);
  });

  it('الصرف: بيانات بنكية صحيحة، حدّ أدنى، طلب واحد مفتوح، ومرجع تحويل', async () => {
    await as(ambassadorToken)(http().post('/api/ambassadors/payouts')).expect(400);
    await as(ambassadorToken)(http().put('/api/ambassadors/bank-details'))
      .send({ accountName: 'سارة السفيرة', bankName: 'الراجحي', iban: 'SA12' })
      .expect(400);
    await as(ambassadorToken)(http().put('/api/ambassadors/bank-details'))
      .send({ accountName: 'سارة السفيرة', bankName: 'الراجحي', iban: 'sa03 8000 0000 6080 1016 7519' })
      .expect(200);

    // ٧٥ أقل من الحدّ الافتراضي (١٠٠)
    await as(ambassadorToken)(http().post('/api/ambassadors/payouts')).expect(400);
    await as(adminToken)(http().patch('/api/settings/admin'))
      .send({ 'ambassadors.minPayout': 50 })
      .expect(200);

    const created = await as(ambassadorToken)(http().post('/api/ambassadors/payouts')).expect(201);
    const payout = unwrap<{ id: string; amount: string; iban: string }>(created.body);
    expect(Number(payout.amount)).toBe(75);
    await as(ambassadorToken)(http().post('/api/ambassadors/payouts')).expect(409);

    const listed = unwrap<Array<{ iban: string }>>(
      (await as(ambassadorToken)(http().get('/api/ambassadors/earnings')).expect(200)).body,
    );
    expect(listed[0]!.iban).toBe('SA03 •••• 7519');

    await as(adminToken)(http().patch(`/api/ambassadors/admin/payouts/${payout.id}/paid`)).send({}).expect(400);
    await as(adminToken)(http().patch(`/api/ambassadors/admin/payouts/${payout.id}/paid`))
      .send({ reference: 'TRX-2026-001' })
      .expect(200);

    const dash = unwrap<{ balance: { earned: number; paid: number; available: number } }>(
      (await as(ambassadorToken)(http().get('/api/ambassadors/dashboard')).expect(200)).body,
    );
    expect(dash.balance).toMatchObject({ earned: 75, paid: 75, available: 0 });
  });

  it('لوحة الأدمن تعرض السفير بأرقامه، والإيقاف يوقف ربط المشتريات الجديدة', async () => {
    const overview = unwrap<Array<{ id: string; code: string; totalSales: number; paid: number }>>(
      (await as(adminToken)(http().get('/api/ambassadors/admin/overview')).expect(200)).body,
    );
    const row = overview.find((r) => r.code === code)!;
    expect(row).toMatchObject({ totalSales: 5, paid: 75 });

    await as(adminToken)(http().patch(`/api/ambassadors/admin/profiles/${row.id}/active`))
      .send({ isActive: false })
      .expect(200);
    const payment = await buy(buyerTokens[6]!, courseId, code);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).ambassadorCode).toBeNull();
  });
});
