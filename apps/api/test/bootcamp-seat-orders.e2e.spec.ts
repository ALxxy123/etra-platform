import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PERMISSIONS } from '@etra/constants';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { CheckoutSessionsService } from '../src/modules/payments/checkout-sessions.service';
import { BootcampSeatOrdersService } from '../src/modules/payments/bootcamp-seat-orders.service';
import { LifecycleDispatcher } from '../src/modules/lifecycle/lifecycle.dispatcher';
import { LifecycleService } from '../src/modules/lifecycle/lifecycle.service';
import { MailService } from '../src/modules/mail/mail.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { PAYMENT_PROVIDER, type IPaymentProvider, type VerifiedWebhook } from '../src/modules/payments/providers/payment-provider.interface';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema, unwrap } from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;
const path = '/api/bootcamp-seat-orders';

describeE2E('paid bootcamp seat orders', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let payments: PaymentsService;
  let provider: IPaymentProvider;
  const http = () => request(app.getHttpServer());
  const auth = (id: string) => `Bearer ${new JwtService({ secret: process.env.JWT_ACCESS_SECRET }).sign({ sub: id })}`;
  const student = (role: 'STUDENT' | 'ADMIN' | 'MENTOR' = 'STUDENT') => prisma.user.create({ data: {
    email: `${randomUUID()}@seats.test`, fullName: 'متعلم تجريبي', role, status: 'ACTIVE', emailVerifiedAt: new Date(),
  } });
  const course = (seats: number) => prisma.course.create({ data: {
    slug: `paid-seats-${randomUUID()}`, title: 'معسكر تجريبي', kind: 'BOOTCAMP',
    deliveryMode: 'RECORDED', status: 'PUBLISHED', price: '499.95', seats,
  } });
  type Order = { id: string; paymentId: string; paymentUrl: string | null; status: string; remaining: number; invites: object[] };
  const orderInput = (courseId: string, quantity = 1) => ({
    courseId, quantity, organization: 'جهة تجريبية', expectedTotalMinor: String(49995 * quantity), requestId: randomUUID(),
  });
  const open = (buyerId: string, input: ReturnType<typeof orderInput>) => http().post(path).set('Authorization', auth(buyerId)).send(input);
  const create = async (buyerId: string, courseId: string, quantity = 1) => unwrap<Order>((await open(buyerId, orderInput(courseId, quantity)).expect(201)).body);
  const read = async (buyerId: string, orderId: string) => unwrap<Order>((await http().get(`${path}/${orderId}`).set('Authorization', auth(buyerId)).expect(200)).body);
  const send = async (order: Order, changes: Partial<VerifiedWebhook> = {}) => {
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: order.paymentId } });
    vi.mocked(provider.verifyWebhook).mockResolvedValueOnce({
      providerPaymentId: `charge-${payment.id}`, verifiedPaymentId: `charge-${payment.id}`,
      providerLinkId: payment.moyasarPaymentId!, metadata: { paymentId: payment.id },
      amount: Number(payment.amount), currency: 'SAR', status: 'paid', ...changes,
    });
    await payments.handleWebhook('fixture');
  };

  beforeAll(async () => {
    applyTestEnv();
    process.env.BOOTCAMP_SEAT_ORDERS_ENABLED = 'true';
    // The suite calls scheduled reconciliation explicitly and never sends network traffic.
    process.env.SCHEDULER_ENABLED = 'false';
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    process.env.SCHEDULER_ENABLED = 'true';
    payments = app.get(PaymentsService);
    provider = app.get(PAYMENT_PROVIDER);
    vi.spyOn(app.get(CheckoutSessionsService), 'policy').mockResolvedValue({
      ttlMs: 30 * 60_000, graceMs: 60 * 60_000, mode: 'live', batchSize: 25, sendLinkExpiry: true,
    });
    vi.spyOn(provider, 'createPayment').mockImplementation(async () => ({
      providerPaymentId: randomUUID(), paymentUrl: `https://pay.example.test/${randomUUID()}`,
    }));
    vi.spyOn(provider, 'verifyWebhook');
    vi.spyOn(provider, 'refund').mockResolvedValue({ confirmed: true });
    vi.spyOn(provider, 'inspectPayment').mockRejectedValue(new Error('unconfigured test provider inspection'));
  });
  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); });

  it('serves availability and the quote to visitors while protecting orders and seat claims', async () => {
    const camp = await course(3);
    const visitorAvailability = await http().get(`${path}/availability`).expect('Cache-Control', 'no-store').expect(200);
    expect(unwrap(visitorAvailability.body)).toMatchObject({ enabled: true });
    const quote = await http().get(`${path}/quote/${camp.id}?quantity=2`).expect(200);
    expect(unwrap(quote.body)).toMatchObject({ quantity: 2, totalMinor: '99990' });
    await http().get(path).expect(401);
    await http().post(`${path}/claim`).send({ token: 'A'.repeat(43) }).expect(401);
    const admin = await student('ADMIN');
    await http().get(path).set('Authorization', auth(admin.id)).expect(403);

    const checkout = app.get(CheckoutSessionsService);
    vi.mocked(checkout.policy).mockResolvedValueOnce({ ...(await checkout.policy()), mode: 'dry-run' });
    const paused = await http().get(`${path}/availability`).expect(200);
    expect(unwrap(paused.body)).toEqual({ enabled: false, directGift: false });
  });

  it('uses one gateway link for retries and reserves the last seat against an individual checkout', async () => {
    const [camp, a, b] = await Promise.all([course(1), student(), student()]);
    const input = orderInput(camp.id);
    const results = await Promise.all([
      open(a.id, input),
      http().post('/api/payments/course').set('Authorization', auth(b.id)).send({ courseId: camp.id }),
    ]);
    expect(results.map((response) => response.status).sort()).toEqual([201, 409]);
    if (results[0].status === 201) {
      const first = unwrap<Order>(results[0].body);
      const replay = unwrap<Order>((await open(a.id, input).expect(201)).body);
      expect(replay.paymentUrl).toBe(first.paymentUrl);
      expect(replay.id).toBe(first.id);
    } else {
      expect(await prisma.bootcampSeatOrder.count({ where: { courseId: camp.id } })).toBe(0);
      expect(await prisma.payment.count({ where: { courseId: camp.id } })).toBe(1);
    }
  });

  it('verifies the exact payment, issues one organization invoice and redeems a private invitation once', async () => {
    const [camp, buyer, learner, stranger] = await Promise.all([course(3), student(), student(), student()]);
    const order = await create(buyer.id, camp.id, 2);
    const issue = (email: string) => http().post(`${path}/${order.id}/invites`).set('Authorization', auth(buyer.id)).send({ email });
    await issue(learner.email).expect(409);
    await http().get(`${path}/${order.id}`).set('Authorization', auth(stranger.id)).expect(404);
    await send(order, { amount: 999.89 });
    await send(order, { providerLinkId: 'wrong-link' });
    expect((await read(buyer.id, order.id)).status).toBe('PAYMENT');
    await send(order);
    await send(order);
    expect((await read(buyer.id, order.id)).status).toBe('READY');
    expect(await prisma.enrollment.count({ where: { courseId: camp.id, studentId: buyer.id } })).toBe(0);
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { paymentId: order.paymentId } });
    expect(invoice.buyerName).toBe('جهة تجريبية');
    expect(invoice.total.toString()).toBe('999.9');
    const issued = unwrap<{ id: string; token: string }>((await issue(learner.email.toUpperCase()).expect(201)).body);
    const saved = await prisma.bootcampSeatInvite.findUniqueOrThrow({ where: { id: issued.id } });
    expect(saved.tokenHash).not.toBe(issued.token);
    expect(JSON.stringify(await read(buyer.id, order.id))).not.toContain(issued.token);
    const claim = (id: string) => http().post(`${path}/claim`).set('Authorization', auth(id)).send({ token: issued.token });
    await claim(stranger.id).expect(403);
    const claims = await Promise.all([claim(learner.id), claim(learner.id)]);
    expect(claims.some((response) => response.status === 201)).toBe(true);
    expect(claims.every((response) => [201, 503].includes(response.status))).toBe(true);
    await claim(learner.id).expect(201);
    expect((await read(buyer.id, order.id)).remaining).toBe(1);
    expect(await prisma.enrollment.count({ where: { courseId: camp.id, studentId: learner.id, status: 'ACTIVE' } })).toBe(1);
    const other = unwrap<{ id: string }>((await issue(stranger.email).expect(201)).body);
    await http().delete(`${path}/${order.id}/invites/${other.id}`).set('Authorization', auth(buyer.id)).expect(200);
    await issue(stranger.email).expect(201);
  });

  it('holds a confirmed late order for review if its released seat has already been taken', async () => {
    const [camp, buyer, learner] = await Promise.all([course(1), student(), student()]);
    const order = await create(buyer.id, camp.id);
    await prisma.payment.update({ where: { id: order.paymentId }, data: { checkoutClosedAt: new Date(), checkoutKey: null } });
    await prisma.enrollment.create({ data: { studentId: learner.id, courseId: camp.id } });
    await send(order);
    expect((await read(buyer.id, order.id)).status).toBe('REVIEW');
    expect(await prisma.bootcampSeatInvite.count({ where: { orderId: order.id } })).toBe(0);
  });

  it('blocks standard refunds after redemption and preserves a separately paid enrollment after a confirmed override', async () => {
    const [camp, buyer, learner, admin] = await Promise.all([course(4), student(), student(), student('ADMIN')]);
    const order = await create(buyer.id, camp.id);
    await send(order);
    const invite = unwrap<{ token: string }>((await http().post(`${path}/${order.id}/invites`).set('Authorization', auth(buyer.id)).send({ email: learner.email }).expect(201)).body);
    await http().post(`${path}/claim`).set('Authorization', auth(learner.id)).send({ token: invite.token }).expect(201);
    expect(await payments.refundContext(order.paymentId)).toMatchObject({ claimedSeats: 1, totalSeats: 1, courseTitle: camp.title });
    await prisma.payment.create({ data: {
      userId: learner.id, courseId: camp.id, type: 'ONE_TIME', status: 'PAID', amount: '499.95', provider: 'STREAMPAY',
    } });
    const before = vi.mocked(provider.refund).mock.calls.length;
    await expect(payments.refundByAdmin(order.paymentId, { reason: 'REQUESTED_BY_CUSTOMER' }, admin.id)).rejects.toThrow('استُلمت مقاعد');
    expect(vi.mocked(provider.refund).mock.calls.length).toBe(before);
    vi.mocked(provider.refund).mockResolvedValueOnce({ providerRefundId: 'pending-test' });
    const intent = { reason: 'REQUESTED_BY_CUSTOMER' as const, override: true, note: 'اختبار استرداد موثّق' };
    expect(await payments.refundByAdmin(order.paymentId, intent, admin.id, [PERMISSIONS.FINANCE_REFUND_OVERRIDE])).toEqual({ status: 'REFUND_PENDING' });
    expect((await read(buyer.id, order.id)).status).toBe('REVIEW');
    await expect(payments.refundByAdmin(order.paymentId, intent, admin.id, [PERMISSIONS.FINANCE_REFUND_OVERRIDE])).rejects.toThrow('REFUND_UNDER_REVIEW');
    vi.mocked(provider.inspectPayment!).mockResolvedValueOnce({ id: `charge-${order.paymentId}`, status: 'REFUNDED', amountMinor: 49995n, refundedMinor: 49995n });
    await payments.syncPendingGatewayRefunds();
    expect((await read(buyer.id, order.id)).status).toBe('REFUNDED');
    expect(await prisma.paymentRefundAudit.findMany({ where: { paymentId: order.paymentId } })).toMatchObject([
      { actorId: admin.id, note: intent.note, overridden: true },
    ]);
    const enrollment = await prisma.enrollment.findUniqueOrThrow({ where: { studentId_courseId: { studentId: learner.id, courseId: camp.id } } });
    expect(enrollment).toMatchObject({ activeGrantId: null, status: 'ACTIVE' });
    expect(vi.mocked(provider.refund).mock.calls.length).toBe(before + 1);
  });

  it('activates the paid gift once and dispatches an escaped, personalized email to the linked account', async () => {
    const [camp, buyer, learner, admin, mentor] = await Promise.all([
      course(3), student(), student(), student('ADMIN'), student('MENTOR'),
    ]);
    await prisma.course.update({ where: { id: camp.id }, data: { mentorId: mentor.id } });
    const adminGet = (url: string) => http().get(url).set('Authorization', auth(admin.id));
    const lifecycleMode = vi.spyOn(app.get(LifecycleService), 'mode', 'get').mockReturnValue('off');
    const mail = app.get(MailService);
    const configured = vi.spyOn(mail, 'isConfigured', 'get').mockReturnValue(true);
    const mailSend = vi.spyOn(mail, 'send').mockResolvedValue(true);
    try {
      const service = app.get(BootcampSeatOrdersService);
      const gift = { email: learner.email.toUpperCase(), message: 'بالتوفيق <b>يا صديقي</b>' };
      await expect(service.create(buyer.id, { ...orderInput(camp.id), gift: { email: 'unknown@example.test' } })).rejects.toThrow('تعذّر تجهيز مقعد');
      const order = await service.create(buyer.id, { ...orderInput(camp.id), gift });
      const salesPath = `/api/reports/admin/mentors/${mentor.id}/sales`;
      expect(unwrap((await adminGet(salesPath).expect(200)).body)).toMatchObject({ total: 0 });
      expect(await prisma.enrollment.count({ where: { studentId: learner.id, courseId: camp.id } })).toBe(0);
      expect(await prisma.lifecycleMessage.count({ where: { userId: learner.id } })).toBe(0);
      await send(order);
      await send(order);
      const list = `/api/payments/admin/page?kind=GIFT&status=PAID&courseId=${camp.id}&q=${encodeURIComponent(learner.email)}`;
      const seatOrder = { courseId: camp.id, courseTitle: camp.title, isGift: true, giftRecipientEmail: learner.email };
      expect(unwrap((await adminGet(list).expect(200)).body)).toMatchObject({
        total: 1, items: [{ id: order.paymentId, user: { id: buyer.id }, bootcampSeatOrder: seatOrder }],
      });
      await http().get(list).set('Authorization', auth(learner.id)).expect(403);
      const detail = await adminGet(`/api/payments/admin/${order.paymentId}`).expect(200);
      expect(unwrap(detail.body)).toMatchObject({ courseId: null, bootcampSeatOrder: seatOrder });
      expect(JSON.stringify(detail.body)).not.toContain(gift.message);
      const sales = await adminGet(salesPath).expect(200);
      expect(unwrap(sales.body)).toMatchObject({
        total: 1, summary: { sales: 1, revenue: 499.95 },
        courses: [{ courseId: camp.id, sales: 1 }],
        rows: [{ id: order.paymentId, studentId: buyer.id, courseTitle: camp.title, isGift: true, giftRecipientEmail: learner.email }],
      });
      const top = await adminGet('/api/reports/admin/top-courses').expect(200);
      expect(unwrap(top.body)).toEqual(expect.arrayContaining([
        expect.objectContaining({ courseId: camp.id, sales: 1, giftSales: 1, revenue: 499.95 }),
      ]));
      const history = await adminGet(`/api/reports/admin/mentors/${mentor.id}/monthly`).expect(200);
      expect(unwrap(history.body)).toMatchObject({ totals: { sales: 1, revenue: 499.95 } });
      const payouts = await adminGet('/api/reports/admin/mentors/payouts').expect(200);
      expect(unwrap<{ items: unknown[] }>(payouts.body).items).toEqual(expect.arrayContaining([
        expect.objectContaining({ mentorId: mentor.id, totalSales: 1, totalRevenue: 499.95 }),
      ]));
      expect(await service.detail(buyer.id, order.id)).toMatchObject({ remaining: 0, giftActivated: true });
      const enrollment = await prisma.enrollment.findUniqueOrThrow({ where: { studentId_courseId: { studentId: learner.id, courseId: camp.id } } });
      expect(enrollment).toMatchObject({ status: 'ACTIVE' });
      const notices = await prisma.lifecycleMessage.findMany({ where: { userId: learner.id } });
      expect(notices).toHaveLength(1);
      expect(notices[0]).toMatchObject({ kind: 'seat_gift', enrollmentId: enrollment.id, data: { giftMessage: gift.message } });
      await app.get(LifecycleDispatcher).process();
      expect(mailSend).toHaveBeenCalledWith(expect.objectContaining({
        to: learner.email, subject: 'وصلتك هدية | إترا',
        html: expect.stringContaining('&lt;b&gt;يا صديقي&lt;/b&gt;'),
        text: expect.stringContaining(gift.message),
      }), { throwOnUncertain: true });
      expect(await prisma.lifecycleMessage.findUnique({ where: { id: notices[0]!.id } })).toMatchObject({ status: 'ACCEPTED' });
    } finally {
      mailSend.mockRestore();
      configured.mockRestore();
      lifecycleMode.mockRestore();
    }
  });

  it('labels a paid invite gift before redemption and records its recipient once claimed', async () => {
    const [camp, buyer, learner, admin, mentor] = await Promise.all([
      course(3), student(), student(), student('ADMIN'), student('MENTOR'),
    ]);
    await prisma.course.update({ where: { id: camp.id }, data: { mentorId: mentor.id } });
    const order = await app.get(BootcampSeatOrdersService).create(buyer.id, {
      ...orderInput(camp.id), giftViaInvite: true,
    });
    await send(order);
    const adminGet = (url: string) => http().get(url).set('Authorization', auth(admin.id)).expect(200);
    const reportPath = `/api/reports/admin/mentors/${mentor.id}/sales`;
    expect(unwrap((await adminGet(reportPath)).body)).toMatchObject({
      rows: [{ id: order.paymentId, isGift: true, giftRecipientEmail: null }],
    });
    const { token } = unwrap<{ token: string }>((await http().post(`${path}/${order.id}/invites`)
      .set('Authorization', auth(buyer.id)).send({ email: learner.email }).expect(201)).body);
    await http().post(`${path}/claim`).set('Authorization', auth(learner.id)).send({ token }).expect(201);
    expect(unwrap((await adminGet(reportPath)).body)).toMatchObject({
      rows: [{ id: order.paymentId, isGift: true, giftRecipientEmail: learner.email }],
    });
    const list = `/api/payments/admin/page?kind=GIFT&q=${encodeURIComponent(learner.email)}`;
    expect(unwrap((await adminGet(list)).body)).toMatchObject({
      total: 1, items: [{ id: order.paymentId, bootcampSeatOrder: { isGift: true, giftRecipientEmail: learner.email } }],
    });
    expect(unwrap((await adminGet('/api/reports/admin/top-courses')).body)).toEqual(expect.arrayContaining([
      expect.objectContaining({ courseId: camp.id, sales: 1, giftSales: 1 }),
    ]));
  });
});
