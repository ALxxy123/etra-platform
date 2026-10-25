import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { Payment } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { PAYMENT_PROVIDER, type IPaymentProvider, type VerifiedWebhook } from '../src/modules/payments/providers/payment-provider.interface';
import { StudentWalletService } from '../src/modules/student-wallet/student-wallet.service';
import {
  applyTestEnv, captureOtpCodes, createTestApp, hasTestDatabase,
  registerAndVerify, resetTestSchema, unwrap,
} from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;

/**
 * The wallet inside the real purchase path: quote → checkout → settlement → enrollment
 * → invoice → refund. Only the payment provider's network calls are replaced.
 */
describeE2E('student wallet checkout, settlement and refund (database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let payments: PaymentsService;
  let wallet: StudentWalletService;
  let provider: IPaymentProvider;
  let createAtGateway: MockInstance<IPaymentProvider['createPayment']>;
  let refundAtGateway: MockInstance<IPaymentProvider['refund']>;
  let http: () => request.Agent;
  let adminId = '';
  let mentorId = '';
  let ownerId = '';
  let ownerToken = '';

  const PRICE_MINOR = '40000';
  const user = () => prisma.user.create({ data: { email: `${randomUUID()}@wallet.test`, fullName: 'Wallet buyer', status: 'ACTIVE' } });
  const setting = (key: string, value: unknown) => prisma.setting.upsert({
    where: { key }, create: { key, value: value as never, group: key.split('.')[0]! }, update: { value: value as never },
  });
  const flags = async (values: Record<string, boolean>) => {
    for (const [name, value] of Object.entries(values)) await setting(`studentWallet.${name}`, value);
  };
  const course = () => prisma.course.create({ data: {
    title: 'Wallet camp', slug: `wallet-${randomUUID()}`, price: 400, isFree: false,
    status: 'PUBLISHED', deliveryMode: 'RECORDED', mentorId,
  } });
  const grant = async (userId: string, amountMinor: string) => {
    const [requester, approver] = await Promise.all([user(), user()]);
    const adjustment = await wallet.requestAdjustment(requester.id, randomUUID(), {
      userId, amountMinor, direction: 'CREDIT', category: 'PROMOTIONAL', kind: 'GIFT', reason: 'Reviewed checkout test award', reference: randomUUID(),
    });
    await wallet.approveAdjustment(approver.id, adjustment.id);
  };
  const balance = (userId: string) => wallet.getSummary(userId, true);
  const buy = (userId: string, courseId: string, key = `wallet-${randomUUID()}`, expectedTotalMinor = PRICE_MINOR) =>
    payments.createCoursePayment(userId, { courseId, useWallet: true, expectedTotalMinor } as never, null, key);
  const paidWebhook = async (payment: Payment) => {
    vi.mocked(provider.verifyWebhook).mockResolvedValueOnce({
      providerPaymentId: randomUUID(), providerLinkId: payment.moyasarPaymentId ?? undefined,
      metadata: { paymentId: payment.id }, amount: Number(payment.amount), currency: 'SAR', status: 'paid',
    } as VerifiedWebhook);
    await payments.handleWebhook('e2e');
  };
  const refundByAdmin = (payment: Payment) =>
    payments.refundByAdmin(payment.id, { reason: 'REQUESTED_BY_CUSTOMER' }, adminId);
  const enrollment = (studentId: string, courseId: string) =>
    prisma.enrollment.findUnique({ where: { studentId_courseId: { studentId, courseId } } });
  const journals = (userId: string, type: string) =>
    prisma.studentWalletJournal.count({ where: { wallet: { userId }, type } });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    payments = app.get(PaymentsService);
    wallet = app.get(StudentWalletService);
    provider = app.get(PAYMENT_PROVIDER);
    http = () => request(app.getHttpServer());
    createAtGateway = vi.spyOn(provider, 'createPayment').mockImplementation(async () => {
      const id = randomUUID();
      return { providerPaymentId: id, paymentUrl: `https://provider.test/${id}` };
    });
    refundAtGateway = vi.spyOn(provider, 'refund').mockResolvedValue({});
    vi.spyOn(provider, 'verifyWebhook').mockRejectedValue(new Error('set per test'));
    adminId = (await prisma.user.create({ data: { email: `${randomUUID()}@etra.test`, fullName: 'Admin', role: 'ADMIN', status: 'ACTIVE' } })).id;
    mentorId = (await prisma.user.create({ data: { email: `${randomUUID()}@etra.test`, fullName: 'Mentor', role: 'MENTOR', status: 'ACTIVE' } })).id;
    const codes = await captureOtpCodes(app);
    const email = `${randomUUID()}@wallet.test`;
    ownerToken = await registerAndVerify(http, codes, { email, fullName: 'Wallet HTTP buyer', password: 'WalletPass123' });
    ownerId = (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
  }, 180_000);

  beforeEach(async () => {
    createAtGateway.mockClear();
    refundAtGateway.mockClear();
    await flags({ visible: true, creditsEnabled: true, spendEnabled: true, cashbackEnabled: false, mixedSpendEnabled: false, providerFinalityVerified: false });
    await setting('studentWallet.allowlist', []);
    await setting('studentWallet.cashbackRateBps', 0);
    await setting('studentWallet.cashbackCapMinor', '0');
  });

  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); });

  it('buys a course fully from the wallet over HTTP: one debit, enrollment, invoice at sale value, mentor share', async () => {
    const camp = await course();
    await grant(ownerId, '50000');
    const quote = await http().post('/api/payments/quote').set('Authorization', `Bearer ${ownerToken}`)
      .send({ courseId: camp.id, useWallet: true }).expect(200);
    expect(unwrap<{ funding: unknown }>(quote.body).funding).toEqual({ totalMinor: PRICE_MINOR, walletMinor: PRICE_MINOR, externalMinor: '0', eligible: true });

    const key = `wallet-${randomUUID()}`;
    const send = (body: Record<string, unknown>) => http().post('/api/payments/course').set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', key).send({ courseId: camp.id, useWallet: true, expectedTotalMinor: PRICE_MINOR, ...body });
    const first = unwrap<{ payment: Payment }>((await send({}).expect(201)).body).payment;
    expect(first).toMatchObject({ status: 'PAID', provider: 'WALLET' });
    expect(Number(first.amount)).toBe(0);
    expect(createAtGateway).not.toHaveBeenCalled();
    expect((await enrollment(ownerId, camp.id))?.status).toBe('ACTIVE');
    expect(await balance(ownerId)).toMatchObject({ availableMinor: '10000', totalSpentMinor: PRICE_MINOR });

    // A lost response retried with the same key replays; a changed body with that key is refused.
    const replay = unwrap<{ payment: Payment }>((await send({}).expect(201)).body).payment;
    expect(replay.id).toBe(first.id);
    await send({ expectedTotalMinor: '39999' }).expect(409);
    expect(await journals(ownerId, 'PURCHASE')).toBe(1);
    expect(await balance(ownerId)).toMatchObject({ availableMinor: '10000' });

    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { paymentId: first.id } });
    expect(Number(invoice.total)).toBe(400);
    const share = await prisma.walletTransaction.findFirst({ where: { referenceId: first.id } });
    expect(Number(share?.amount)).toBeGreaterThan(0);
    expect((await wallet.reconcile(ownerId)).passed).toBe(true);
  });

  it('refunds a full-wallet order back to the wallet once, revokes access and never calls the gateway', async () => {
    const [buyer, camp] = await Promise.all([user(), course()]);
    await grant(buyer.id, '50000');
    const { payment } = await buy(buyer.id, camp.id);
    await refundByAdmin(payment);
    await refundByAdmin(payment);
    expect(refundAtGateway).not.toHaveBeenCalled();
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('REFUNDED');
    expect((await enrollment(buyer.id, camp.id))?.status).toBe('CANCELLED');
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '50000' });
    expect(await journals(buyer.id, 'REFUND')).toBe(1);
    expect((await prisma.studentWalletOrder.findUniqueOrThrow({ where: { paymentId: payment.id } })).status).toBe('REFUNDED');
    expect((await wallet.reconcile(buyer.id)).passed).toBe(true);
  });

  it('refuses every unsafe checkout without moving money or creating a payment', async () => {
    const [buyer, camp] = await Promise.all([user(), course()]);
    await grant(buyer.id, '50000');
    const noPayment = async () => expect(await prisma.payment.count({ where: { userId: buyer.id } })).toBe(0);

    await expect(buy(buyer.id, camp.id, 'short')).rejects.toThrow('IDEMPOTENCY_KEY_REQUIRED');
    await expect(payments.createCoursePayment(buyer.id, { courseId: camp.id, useWallet: true } as never, null, `wallet-${randomUUID()}`)).rejects.toThrow('CHECKOUT_QUOTE_REQUIRED');
    await expect(payments.createCoursePayment(buyer.id, { courseId: camp.id, useWallet: true, expectedTotalMinor: PRICE_MINOR, method: 'tabby' } as never, null, `wallet-${randomUUID()}`)).rejects.toThrow('WALLET_TABBY_UNAVAILABLE');
    // Price changed after the quote: the server total wins and the order is refused.
    await expect(buy(buyer.id, camp.id, undefined, '35000')).rejects.toThrow('CHECKOUT_CHANGED');
    await flags({ spendEnabled: false });
    expect((await payments.quote(buyer.id, { courseId: camp.id, useWallet: true })).funding).toMatchObject({ eligible: false, walletMinor: '0', reason: 'WALLET_SPEND_DISABLED' });
    await expect(buy(buyer.id, camp.id)).rejects.toThrow('WALLET_SPEND_DISABLED');
    await noPayment();
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '50000', reservedMinor: '0' });
  });

  it('keeps mixed funding closed while provider finality is unverified', async () => {
    const [buyer, camp] = await Promise.all([user(), course()]);
    await grant(buyer.id, '30000');
    expect((await payments.quote(buyer.id, { courseId: camp.id, useWallet: true })).funding).toMatchObject({ eligible: false, reason: 'MIXED_WALLET_DISABLED' });
    await expect(buy(buyer.id, camp.id)).rejects.toThrow('MIXED_WALLET_DISABLED');
    expect(await prisma.payment.count({ where: { userId: buyer.id } })).toBe(0);
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '30000', reservedMinor: '0' });
  });

  it('lets exactly one of two parallel wallet checkouts for the same course through', async () => {
    const [buyer, camp] = await Promise.all([user(), course()]);
    await grant(buyer.id, '50000');
    await grant(buyer.id, '50000');
    const results = await Promise.allSettled([buy(buyer.id, camp.id), buy(buyer.id, camp.id)]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(String((results.find(result => result.status === 'rejected') as PromiseRejectedResult).reason?.message)).toContain('CHECKOUT_ALREADY_EXISTS');
    expect(await journals(buyer.id, 'PURCHASE')).toBe(1);
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '60000' });
  });

  it('mixed funding (gated): reserves wallet, charges only the remainder, captures once and awards cashback on cash only', async () => {
    await flags({ mixedSpendEnabled: true, providerFinalityVerified: true, cashbackEnabled: true });
    await setting('studentWallet.cashbackRateBps', 500);
    await setting('studentWallet.cashbackCapMinor', '100000');
    const [buyer, camp] = await Promise.all([user(), course()]);
    await grant(buyer.id, '30000');

    const { payment } = await buy(buyer.id, camp.id);
    expect(payment).toMatchObject({ status: 'PENDING', provider: 'STREAMPAY' });
    expect(Number(payment.amount)).toBe(100);
    expect(createAtGateway).toHaveBeenCalledWith(expect.objectContaining({ amount: 100 }));
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '0', reservedMinor: '30000' });
    expect(await enrollment(buyer.id, camp.id)).toBeNull();

    await paidWebhook(payment);
    await paidWebhook(payment);
    expect((await enrollment(buyer.id, camp.id))?.status).toBe('ACTIVE');
    expect(await journals(buyer.id, 'CAPTURE')).toBe(1);
    // 5% of the 100 SAR paid by card, never of the 300 SAR paid from rewards.
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '0', reservedMinor: '0', pendingMinor: '500' });
    expect(await journals(buyer.id, 'CASHBACK')).toBe(1);
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { paymentId: payment.id } });
    expect(Number(invoice.total)).toBe(400);

    // Refund: the card part goes back to the card, the wallet part to the wallet, the reward is withdrawn.
    await refundByAdmin(payment);
    expect(refundAtGateway).toHaveBeenCalledTimes(1);
    expect(refundAtGateway).toHaveBeenCalledWith(expect.objectContaining({ amount: 100 }));
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '30000', reservedMinor: '0', pendingMinor: '0' });
    expect((await prisma.studentWalletCashbackAward.findFirstOrThrow({ where: { sourceId: `payment:${payment.id}:cashback` } })).status).toBe('REVERSED');
    expect((await enrollment(buyer.id, camp.id))?.status).toBe('CANCELLED');
    expect((await wallet.reconcile(buyer.id)).passed).toBe(true);
  });

  it('awards no cashback on a purchase paid entirely from the wallet', async () => {
    await flags({ cashbackEnabled: true });
    await setting('studentWallet.cashbackRateBps', 500);
    await setting('studentWallet.cashbackCapMinor', '100000');
    const [buyer, camp] = await Promise.all([user(), course()]);
    await grant(buyer.id, '40000');
    await buy(buyer.id, camp.id);
    expect(await journals(buyer.id, 'CASHBACK')).toBe(0);
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '0', pendingMinor: '0' });
  });

  it('leaves ordinary card checkout unchanged while the wallet is off', async () => {
    await flags({ visible: false, creditsEnabled: false, spendEnabled: false });
    const [buyer, camp] = await Promise.all([user(), course()]);
    const { payment } = await payments.createCoursePayment(buyer.id, { courseId: camp.id } as never, null);
    expect(payment).toMatchObject({ status: 'PENDING', provider: 'STREAMPAY' });
    expect(Number(payment.amount)).toBe(400);
    expect(payment.metadata).not.toHaveProperty('studentWalletOrderId');
    expect(payment.metadata).not.toHaveProperty('cashback');
    await paidWebhook(payment);
    expect((await enrollment(buyer.id, camp.id))?.status).toBe('ACTIVE');
    expect(await prisma.studentWallet.count({ where: { userId: buyer.id } })).toBe(0);
  });
});
