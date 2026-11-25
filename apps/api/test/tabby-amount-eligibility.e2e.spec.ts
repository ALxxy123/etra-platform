import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { PAYMENT_PROVIDER, type IPaymentProvider } from '../src/modules/payments/providers/payment-provider.interface';
import { TabbyProvider } from '../src/modules/payments/providers/tabby/tabby.provider';
import { SettingsService } from '../src/modules/settings/settings.service';
import {
  applyTestEnv, captureOtpCodes, createTestApp, hasTestDatabase,
  registerAndVerify, resetTestSchema, unwrap,
} from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;

/**
 * حدّ مبلغ التقسيط مع تابي على تطبيق Nest حقيقي وقاعدة PostgreSQL حقيقية:
 * HTTP ← الحراس ← zod ← الخدمات ← المعاملة ← SQL. المُحاكى وحده نداءات
 * الشبكة إلى تابي وStreamPay.
 *
 * ما لا يثبته اختبار الوحدة ويثبته هذا: الرفض داخل معاملة الشراء **يلغيها
 * فعلاً** — لا صفّ دفعة، ولا حجز كوبون، ولا استبدال لعملية قائمة.
 */
describeE2E('Tabby minimum amount (database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let token = '';
  let buyerId = '';
  let tabbyCreate: MockInstance<TabbyProvider['createPayment']>;
  let tabbyPrescore: MockInstance<TabbyProvider['prescore']>;
  let cardCreate: MockInstance<IPaymentProvider['createPayment']>;

  const course = (price: number) => prisma.course.create({ data: {
    title: `Tabby camp ${price}`, slug: `tabby-${randomUUID()}`, price, isFree: false,
    status: 'PUBLISHED', deliveryMode: 'RECORDED',
  } });
  const fixedCoupon = (value: number) => prisma.coupon.create({ data: {
    code: `TABBY${randomUUID().slice(0, 8).toUpperCase()}`, type: 'FIXED', value, courseIds: [], maxPerUser: 5,
  } });
  const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`);
  const payCourse = (body: Record<string, unknown>) =>
    auth(http().post('/api/payments/course')).send({ method: 'tabby', ...body });
  const paymentsFor = (courseId: string) => prisma.payment.findMany({ where: { userId: buyerId, courseId } });
  const setMinimum = async (minor: number) => {
    await prisma.setting.upsert({
      where: { key: 'payments.tabby.minAmountMinor' },
      create: { key: 'payments.tabby.minAmountMinor', value: minor, group: 'finance' },
      update: { value: minor },
    });
    app.get(SettingsService).invalidate();
  };

  beforeAll(async () => {
    applyTestEnv();
    Object.assign(process.env, {
      TABBY_ENABLED: 'true',
      TABBY_MODE: 'sandbox',
      TABBY_SECRET_KEY: 'sk_test_e2e',
      TABBY_PUBLIC_KEY: 'pk_test_e2e',
      TABBY_WEBHOOK_SECRET: 'tabby-e2e-webhook',
      // خارج الإنتاج: كل الحسابات حسابات فحص.
      TABBY_QA_EMAILS: '*',
    });
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());

    const tabby = app.get(TabbyProvider);
    tabbyCreate = vi.spyOn(tabby, 'createPayment').mockImplementation(async () => ({
      providerPaymentId: randomUUID(),
      paymentUrl: `https://checkout.tabby.sa/?sessionId=${randomUUID()}`,
    }));
    tabbyPrescore = vi.spyOn(tabby, 'prescore').mockResolvedValue({ available: true });
    cardCreate = vi.spyOn(app.get<IPaymentProvider>(PAYMENT_PROVIDER), 'createPayment').mockImplementation(async () => {
      const id = randomUUID();
      return { providerPaymentId: id, paymentUrl: `https://provider.test/${id}` };
    });

    const codes = await captureOtpCodes(app);
    const email = `${randomUUID()}@tabby.test`;
    token = await registerAndVerify(http, codes, { email, fullName: 'Tabby buyer', password: 'TabbyPass123' });
    buyerId = (await prisma.user.update({ where: { email }, data: { phone: '+966501234567' } })).id;
  }, 180_000);

  beforeEach(async () => {
    tabbyCreate.mockClear();
    tabbyPrescore.mockClear();
    cardCreate.mockClear();
    await setMinimum(10_100);
  });

  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); });

  it('GET /payments/methods يعلن الحدّ بالهللة مع المفتاح العام وحده', async () => {
    const res = await auth(http().get('/api/payments/methods')).expect(200);
    const methods = unwrap<{ tabby: Record<string, unknown> }>(res.body);
    expect(methods.tabby).toEqual({ enabled: true, publicKey: 'pk_test_e2e', merchantCode: 'ETRA', minAmountMinor: 10_100 });
    expect(JSON.stringify(res.body)).not.toMatch(/sk_test/);
  });

  it.each([50, 99.99, 100, 100.99])('%s ريال: الأهلية «غير مؤهَّل» بلا نداء تابي، والشراء المباشر ٤٢٢ بلا أي صفّ', async (price) => {
    const camp = await course(price);

    const eligibility = await auth(http().post('/api/payments/tabby/eligibility')).send({ courseId: camp.id }).expect(200);
    expect(unwrap(eligibility.body)).toMatchObject({ available: false, reason: 'amount_not_eligible', minAmountMinor: 10_100 });
    expect(tabbyPrescore).not.toHaveBeenCalled();

    // تجاوز الواجهة: نداء الـAPI مباشرةً بتابي.
    const res = await payCourse({ courseId: camp.id }).expect(422);
    expect(JSON.stringify(res.body)).toContain('101 ريال');
    expect(tabbyCreate).not.toHaveBeenCalled();
    expect(await paymentsFor(camp.id)).toEqual([]);
  });

  it.each([101, 150, 1000])('%s ريال: جلسة تابي بالمبلغ نفسه، ودفعة TABBY واحدة', async (price) => {
    const camp = await course(price);
    const res = await payCourse({ courseId: camp.id }).expect(201);
    expect(unwrap<{ paymentUrl: string }>(res.body).paymentUrl).toMatch(/^https:\/\/checkout\.tabby\.sa\//);
    expect(tabbyCreate).toHaveBeenCalledOnce();
    expect(tabbyCreate.mock.calls[0]![0].amount).toBe(price);
    const rows = await paymentsFor(camp.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ provider: 'TABBY', status: 'PENDING' });
    expect(Number(rows[0]!.amount)).toBe(price);
  });

  it('١٥٠ وكوبون ⇒ ٩٠: رفض يلغي المعاملة كلها — لا دفعة ولا حجز كوبون؛ وبإزالته ⇒ ١٥٠ وتابي يعمل', async () => {
    const camp = await course(150);
    const coupon = await fixedCoupon(60);

    const quote = await auth(http().post('/api/payments/quote')).send({ courseId: camp.id, couponCode: coupon.code }).expect(200);
    expect(unwrap<{ total: number }>(quote.body).total).toBe(90);
    const eligibility = await auth(http().post('/api/payments/tabby/eligibility'))
      .send({ courseId: camp.id, couponCode: coupon.code }).expect(200);
    expect(unwrap(eligibility.body)).toMatchObject({ available: false, reason: 'amount_not_eligible' });

    await payCourse({ courseId: camp.id, couponCode: coupon.code }).expect(422);
    expect(tabbyCreate).not.toHaveBeenCalled();
    expect(await paymentsFor(camp.id)).toEqual([]);
    // الحجز يُحسب من دفعات تحمل الكوبون: لا صفّ ⇒ لا حجز، والعدّاد لم يتحرّك.
    expect(await prisma.payment.count({ where: { couponId: coupon.id } })).toBe(0);
    expect((await prisma.coupon.findUniqueOrThrow({ where: { id: coupon.id } })).redemptionCount).toBe(0);

    const restored = await auth(http().post('/api/payments/tabby/eligibility')).send({ courseId: camp.id }).expect(200);
    expect(unwrap(restored.body)).toEqual({ available: true, needsPhone: false });
    expect(tabbyPrescore).toHaveBeenCalledWith(expect.objectContaining({ amount: 150 }));
    await payCourse({ courseId: camp.id }).expect(201);
    expect(tabbyCreate.mock.calls[0]![0].amount).toBe(150);
  });

  it('رفضٌ لتابي لا يمسّ عملية بطاقة قائمة لنفس المعسكر (لا استبدال)', async () => {
    const camp = await course(150);
    const coupon = await fixedCoupon(60);
    await auth(http().post('/api/payments/course')).send({ courseId: camp.id }).expect(201);
    const [card] = await paymentsFor(camp.id);
    expect(card).toMatchObject({ provider: 'STREAMPAY' });

    await payCourse({ courseId: camp.id, couponCode: coupon.code }).expect(422);
    const after = await prisma.payment.findUniqueOrThrow({ where: { id: card!.id } });
    expect(after.checkoutSupersededAt).toBeNull();
    expect(after.checkoutKey).toBe(card!.checkoutKey);
    expect(await paymentsFor(camp.id)).toHaveLength(1);
  });

  it('البطاقة لا تتأثّر: ٥٠ ريالاً بالبطاقة تُنشأ كما كانت', async () => {
    const camp = await course(50);
    await auth(http().post('/api/payments/course')).send({ courseId: camp.id }).expect(201);
    expect(cardCreate).toHaveBeenCalledOnce();
    expect(tabbyCreate).not.toHaveBeenCalled();
  });

  it('المحفظة مع تابي مرفوضة صراحةً (لا مبلغ مختلط يصل تابي)', async () => {
    const camp = await course(500);
    const res = await auth(http().post('/api/payments/course'))
      .set('Idempotency-Key', `tabby-wallet-${randomUUID()}`)
      .send({ courseId: camp.id, method: 'tabby', useWallet: true, expectedTotalMinor: '50000' });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(tabbyCreate).not.toHaveBeenCalled();
    expect(await paymentsFor(camp.id)).toEqual([]);
  });

  it('الحدّ إعدادٌ في القاعدة: ٥٠ ريالاً يتيح ٩٠، ثم ٢٠٠ يمنع ١٥٠ — بلا إعادة نشر', async () => {
    const ninety = await course(90);
    await setMinimum(5_000);
    await payCourse({ courseId: ninety.id }).expect(201);
    expect(tabbyCreate.mock.calls[0]![0].amount).toBe(90);

    const oneFifty = await course(150);
    await setMinimum(20_000);
    const res = await payCourse({ courseId: oneFifty.id }).expect(422);
    expect(JSON.stringify(res.body)).toContain('200 ريال');
    expect(await paymentsFor(oneFifty.id)).toEqual([]);
  });

  it('طلبان متزامنان بتابي لنفس المعسكر: عملية مفتوحة واحدة فقط (idempotency قائم)', async () => {
    const camp = await course(150);
    tabbyCreate.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return { providerPaymentId: randomUUID(), paymentUrl: `https://checkout.tabby.sa/?sessionId=${randomUUID()}` };
    });
    const results = await Promise.all([payCourse({ courseId: camp.id }), payCourse({ courseId: camp.id })]);
    expect(results.map((r) => r.status).sort()).toEqual(expect.arrayContaining([201]));
    for (const r of results) expect([201, 409]).toContain(r.status);
    const open = await prisma.payment.count({ where: { userId: buyerId, courseId: camp.id, checkoutKey: { not: null } } });
    expect(open).toBe(1);
  });

  it('السعر يتغيّر بين الأهلية والشراء (١٥٠ ⇒ ٩٠): الخادم يحاسب بالسعر الجديد ويرفض', async () => {
    const camp = await course(150);
    const ok = await auth(http().post('/api/payments/tabby/eligibility')).send({ courseId: camp.id }).expect(200);
    expect(unwrap(ok.body)).toEqual({ available: true, needsPhone: false });
    await prisma.course.update({ where: { id: camp.id }, data: { price: 90 } });
    await payCourse({ courseId: camp.id }).expect(422);
    expect(tabbyCreate).not.toHaveBeenCalled();
    expect(await paymentsFor(camp.id)).toEqual([]);
  });
});
