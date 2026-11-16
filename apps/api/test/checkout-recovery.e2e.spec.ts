import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Payment, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { AmbassadorDiscountService } from '../src/modules/ambassadors/ambassador-discount.service';
import { MailService } from '../src/modules/mail/mail.service';
import { MessagingService } from '../src/modules/notifications/messaging.service';
import { AbandonedCheckoutService } from '../src/modules/payments/abandoned-checkout.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { PAYMENT_PROVIDER, type IPaymentProvider } from '../src/modules/payments/providers/payment-provider.interface';
import { applyTestEnv, captureOtpCodes, createTestApp, hasTestDatabase, registerAndVerify, resetTestSchema, unwrap } from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;
const HOUR = 3_600_000;

describeE2E('checkout recovery', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let recovery: AbandonedCheckoutService;
  let mail: MailService;
  let messaging: MessagingService;
  let ownerId: string;
  let token: string;
  let otherToken: string;
  let provider: Required<IPaymentProvider>;
  const http = () => request(app.getHttpServer());
  const user = () => prisma.user.create({ data: { email: `${randomUUID()}@recovery.test`, fullName: 'Test buyer', status: 'ACTIVE', phone: '0512345678' } });
  const bootcamp = () => prisma.course.create({ data: {
    slug: `recovery-${randomUUID()}`, title: 'معسكر الاختبار', kind: 'BOOTCAMP', deliveryMode: 'RECORDED', status: 'PUBLISHED', price: 499,
  } });
  const checkout = async (age: number, data: Partial<Prisma.PaymentUncheckedCreateInput> = {}) => {
    const userId = data.userId ?? (await user()).id;
    const courseId = data.courseId ?? (await bootcamp()).id;
    return prisma.payment.create({ data: {
      userId, courseId, provider: 'STREAMPAY', type: 'ONE_TIME', status: 'PENDING', amount: 499,
      createdAt: new Date(Date.now() - age * HOUR), checkoutExpiresAt: new Date(Date.now() - (age - 1) * HOUR),
      checkoutKey: `course:${userId}:${courseId}`, checkoutUrl: `https://pay.test/${randomUUID()}`, moyasarPaymentId: randomUUID(),
      ...data,
    } });
  };

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    recovery = app.get(AbandonedCheckoutService);
    mail = app.get(MailService);
    messaging = app.get(MessagingService);
    const config = app.get(ConfigService);
    const get = config.get.bind(config);
    vi.spyOn(config, 'get').mockImplementation((key: string) => key === 'WHATSAPP_TEMPLATE_CHECKOUT_FOLLOWUP' ? 'checkout_followup' : get(key));
    vi.spyOn(messaging, 'isEnabled', 'get').mockReturnValue(true);
    vi.spyOn(messaging, 'sendToUser').mockResolvedValue(true);
    provider = app.get(PAYMENT_PROVIDER);
    vi.spyOn(provider, 'inspectPaymentLink').mockResolvedValue({ status: 'ACTIVE', validUntil: null, amountCollected: 0 });
    vi.spyOn(provider, 'listLinkPayments').mockResolvedValue([]);
    vi.spyOn(provider, 'createPayment').mockImplementation(async () => ({
      providerPaymentId: randomUUID(), paymentUrl: `https://pay.test/${randomUUID()}`,
    }));
    const codes = await captureOtpCodes(app);
    const register = (email: string) => registerAndVerify(http, codes, { email, fullName: 'Test buyer', password: 'RecoveryPass123' });
    token = await register('resume-owner@recovery.test');
    otherToken = await register('resume-other@recovery.test');
    const owner = await prisma.user.update({ where: { email: 'resume-owner@recovery.test' }, data: { phone: '0512345678' } });
    ownerId = owner.id;
  }, 180_000);

  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); });

  it('points a wallet checkout conflict to the current payment without opening another', async () => {
    const camp = await bootcamp();
    const current = await checkout(0.1, { userId: ownerId, courseId: camp.id });
    await checkout(0, { userId: ownerId, courseId: camp.id, checkoutKey: null, checkoutSupersededAt: new Date() });

    const result = await http().post('/api/payments/course')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', randomUUID())
      .send({ courseId: camp.id, useWallet: true, expectedTotalMinor: '49900' })
      .expect(409);
    expect(result.body.error).toMatchObject({ message: 'CHECKOUT_ALREADY_EXISTS', paymentId: current.id });
    expect(await prisma.payment.count({ where: { userId: ownerId, courseId: camp.id } })).toBe(2);
    const resumed = await http().get(`/api/payments/mine/${current.id}/resume`)
      .set('Authorization', `Bearer ${token}`).expect(200);
    expect(unwrap(resumed.body)).toMatchObject({ state: 'payable', paymentUrl: current.checkoutUrl });
  });

  it('only exposes the existing payable link to its owner, then falls back after expiry', async () => {
    const payment = await checkout(0.1, { userId: ownerId });
    const route = `/api/payments/mine/${payment.id}/resume`;
    await http().get(route).expect(401);
    await http().get(route).set('Authorization', `Bearer ${otherToken}`).expect(404);
    const own = () => http().get(route).set('Authorization', `Bearer ${token}`);
    const open = await own().expect(200).expect('Cache-Control', 'private, no-store');
    expect(unwrap(open.body)).toMatchObject({ state: 'payable', paymentUrl: payment.checkoutUrl });

    await prisma.payment.update({ where: { id: payment.id }, data: { checkoutExpiresAt: new Date(0) } });
    vi.mocked(provider.inspectPaymentLink).mockResolvedValueOnce({ status: 'COMPLETED', validUntil: new Date(0), amountCollected: 0 });
    const expired = unwrap((await own().expect(200)).body);
    expect(expired).toMatchObject({ state: 'review', resultPath: `/payment/callback?paymentId=${payment.id}` });
    expect(expired).not.toHaveProperty('paymentUrl');
    await prisma.payment.update({ where: { id: payment.id }, data: { checkoutClosedAt: new Date() } });
    expect(unwrap((await own().expect(200)).body)).toMatchObject({ state: 'restart', coursePath: expect.stringMatching(/^\/bootcamps\//) });
    await prisma.payment.update({ where: { id: payment.id }, data: { settlementPending: true } });
    expect(unwrap((await own().expect(200)).body)).toMatchObject({ state: 'review' });
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'PAID', settlementPending: false } });
    expect(unwrap((await own().expect(200)).body)).toMatchObject({ state: 'finished', resultPath: `/payment/callback?paymentId=${payment.id}` });
  });

  it('recovers a legacy link from StreamPay without issuing a replacement', async () => {
    const payment = await checkout(12, { userId: ownerId, checkoutKey: null, checkoutExpiresAt: null, checkoutUrl: null });
    const originalUrl = 'https://pay.test/original';
    vi.mocked(provider.inspectPaymentLink).mockResolvedValueOnce({
      status: 'ACTIVE', validUntil: null, amountCollected: 0, paymentUrl: originalUrl,
    });
    const own = () => http().get(`/api/payments/mine/${payment.id}/resume`).set('Authorization', `Bearer ${token}`);
    expect(unwrap((await own().expect(200)).body)).toMatchObject({ state: 'payable', paymentUrl: originalUrl });
    expect(await prisma.payment.count({ where: { userId: ownerId, courseId: payment.courseId } })).toBe(1);
  });

  it('does not reoffer a personal discount link when its price or membership changes', async () => {
    const owner = await prisma.user.findUniqueOrThrow({ where: { id: ownerId } });
    const profile = await prisma.ambassadorProfile.create({ data: { userId: ownerId, code: 'ETRARECOVERY' } });
    await prisma.ambassadorApplication.create({ data: {
      userId: ownerId, fullName: owner.fullName, email: owner.email,
      channels: 'Student community', motivation: 'Approved student ambassador', status: 'APPROVED',
    } });
    const coupon = await app.get(AmbassadorDiscountService).ensureForActiveMember(ownerId);
    const payment = await checkout(0.1, {
      userId: ownerId, couponId: coupon!.id, originalAmount: 499, discountAmount: 124.75, amount: 374.25,
    });
    const own = () => http().get(`/api/payments/mine/${payment.id}/resume`).set('Authorization', `Bearer ${token}`);
    expect(unwrap((await own().expect(200)).body)).toMatchObject({ state: 'payable', paymentUrl: payment.checkoutUrl });

    await prisma.coupon.update({ where: { id: coupon!.id }, data: { value: 20 } });
    const changed = unwrap((await own().expect(200)).body);
    expect(changed).toMatchObject({ state: 'unavailable' });
    expect(changed).not.toHaveProperty('paymentUrl');

    await prisma.coupon.update({ where: { id: coupon!.id }, data: { value: 25 } });
    await prisma.ambassadorProfile.update({ where: { id: profile.id }, data: { isActive: false } });
    const suspended = unwrap((await own().expect(200)).body);
    expect(suspended).toMatchObject({ state: 'unavailable' });
    expect(suspended).not.toHaveProperty('paymentUrl');

    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'PAID' } });
    expect(unwrap((await own().expect(200)).body)).toMatchObject({ state: 'finished' });
  });

  it('settles a payment already collected by StreamPay when the owner refreshes', async () => {
    const payment = await checkout(3, { userId: ownerId });
    const route = `/api/payments/mine/${payment.id}/resume`;
    await http().post(route).set('Authorization', `Bearer ${otherToken}`).expect(404);
    vi.mocked(provider.inspectPaymentLink).mockResolvedValueOnce({
      status: 'COMPLETED', validUntil: payment.checkoutExpiresAt, amountCollected: 499,
    });
    vi.mocked(provider.listLinkPayments).mockResolvedValueOnce([{ id: 'collected', status: 'SUCCEEDED', amountMinor: 49900n }]);
    const fetchPayment = vi.spyOn(provider, 'fetchLinkPayment').mockResolvedValueOnce({
      providerPaymentId: 'collected', verifiedPaymentId: 'collected', status: 'paid',
      amount: 499, currency: 'SAR', metadata: {}, providerLinkId: payment.moyasarPaymentId!,
    });
    try {
      expect(unwrap((await http().post(route).set('Authorization', `Bearer ${token}`).expect(200)).body))
        .toMatchObject({ state: 'finished', resultPath: `/payment/callback?paymentId=${payment.id}` });
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'PAID' });
    } finally { fetchPayment.mockRestore(); }
  });

  it('allows a fresh checkout after closing an uncharged mixed order, and sends a late success to review', async () => {
    const camp = await bootcamp();
    const orderId = randomUUID();
    const payment = await checkout(80, {
      userId: ownerId, courseId: camp.id, linkDeactivationError: 'wallet_finality_review',
      metadata: { studentWalletOrderId: orderId },
    });
    await prisma.studentWalletOrder.create({ data: {
      id: orderId, paymentId: payment.id, userId: ownerId, courseId: camp.id,
      totalMinor: 52400n, walletMinor: 2500n, externalMinor: 49900n,
      idempotencyKey: randomUUID(), snapshot: {},
    } });
    const refresh = () => http().post(`/api/payments/mine/${payment.id}/resume`).set('Authorization', `Bearer ${token}`);
    const expired = { status: 'COMPLETED' as const, validUntil: payment.checkoutExpiresAt, amountCollected: 0 };
    vi.mocked(provider.inspectPaymentLink).mockResolvedValueOnce(expired);
    vi.mocked(provider.listLinkPayments).mockResolvedValueOnce([{ id: 'attempt', status: 'PROCESSING', amountMinor: 49900n }]);
    expect(unwrap((await refresh().expect(200)).body)).toMatchObject({ state: 'review' });
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).checkoutClosedAt).toBeNull();

    vi.mocked(provider.inspectPaymentLink).mockResolvedValueOnce(expired);
    expect(unwrap((await refresh().expect(200)).body)).toMatchObject({ state: 'restart' });
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({
      status: 'FAILED', checkoutKey: null, checkoutClosedAt: expect.any(Date),
    });
    expect(await prisma.studentWalletOrder.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'CANCELLED' });

    const created = unwrap<{ payment: Payment }>((await http().post('/api/payments/course')
      .set('Authorization', `Bearer ${token}`).send({ courseId: camp.id }).expect(201)).body);
    expect(created.payment.id).not.toBe(payment.id);

    await app.get(PaymentsService).settlePayment(payment, true);
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({
      status: 'FAILED', metadata: { walletSettlementReviewAt: expect.any(String) },
    });
    expect(await prisma.enrollment.count({ where: { studentId: ownerId, courseId: camp.id } })).toBe(0);
  });

  it('emails at one hour at most once, skipping new, paid, replaced, opted-out and settling checkouts', async () => {
    const send = vi.spyOn(mail, 'send').mockResolvedValue(true);
    try {
      const eligible = await checkout(1.1, { metadata: { gateway: 'STREAMPAY' } });
      const optedOut = await user();
      await prisma.lifecyclePreference.create({ data: { userId: optedOut.id, reminders: false } });
      await checkout(0.9);
      await checkout(1.2, { status: 'PAID', checkoutKey: null });
      await checkout(1.2, { settlementPending: true });
      await checkout(1.2, { checkoutSupersededAt: new Date() });
      await checkout(1.2, { userId: optedOut.id });
      await checkout(1.2, { metadata: { abandonedReminderAt: new Date().toISOString() } });

      await Promise.all([recovery.remindAll(), recovery.remindAll()]);
      await recovery.remindAll();
      expect(send).toHaveBeenCalledOnce();
      expect(send.mock.calls[0]![0].text).toContain(`/payment/resume?paymentId=${eligible.id}`);
      expect(send.mock.calls[0]![0].text).toContain('/email/unsubscribe?token=');
      expect(send.mock.calls[0]![0].text).not.toContain(eligible.checkoutUrl);
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: eligible.id } })).metadata)
        .toMatchObject({ gateway: 'STREAMPAY', abandonedReminderAt: expect.any(String) });
    } finally { send.mockRestore(); }
  });

  it('requires per-checkout WhatsApp consent, sends one approved-template follow-up after 24 hours and checks the destination again', async () => {
    const camp = await bootcamp();
    const option = unwrap<{ consentKey: string; phoneLastFour: string }>((await http().get('/api/payments/checkout-reminder')
      .set('Authorization', `Bearer ${token}`).expect(200)).body);
    expect(option.phoneLastFour).toBe('5678');
    const { payment } = unwrap<{ payment: { id: string } }>((await http().post('/api/payments/course')
      .set('Authorization', `Bearer ${token}`).send({ courseId: camp.id, checkoutWhatsAppReminder: option.consentKey }).expect(201)).body);
    const age = async (id: string, hours: number) => {
      const row = await prisma.payment.findUniqueOrThrow({ where: { id } });
      await prisma.payment.update({ where: { id }, data: { createdAt: new Date(Date.now() - hours * HOUR), checkoutExpiresAt: new Date(0),
        metadata: { ...row.metadata as Prisma.JsonObject, abandonedReminderAt: new Date().toISOString() } } });
    };
    const unconsented = await checkout(25, { metadata: { abandonedReminderAt: new Date().toISOString() } });
    const switched = await checkout(25);
    const switchedOption = await recovery.whatsappOption(switched.userId);
    await recovery.recordWhatsAppConsent(switched.userId, switched.id, switchedOption!.consentKey);
    await age(switched.id, 25);
    await prisma.user.update({ where: { id: switched.userId }, data: { phone: '0599999999' } });
    const send = vi.mocked(messaging.sendToUser);
    send.mockClear();

    await age(payment.id, 23);
    await recovery.remindAll();
    expect(send).not.toHaveBeenCalled();
    await age(payment.id, 24.1);
    await recovery.remindAll();
    await recovery.remindAll();
    expect(send).toHaveBeenCalledExactlyOnceWith(ownerId, {
      templateKey: 'checkout_followup', text: '', variables: [camp.title, `http://localhost:3000/payment/resume?paymentId=${payment.id}`],
    }, '966512345678');
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: unconsented.id } })).metadata).not.toHaveProperty('checkoutWhatsAppReminderAt');
  });
});
