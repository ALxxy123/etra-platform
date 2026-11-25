import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { Payment } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { AmbassadorDiscountService } from '../src/modules/ambassadors/ambassador-discount.service';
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
  // Wallet requesters and approvers are staff; only ADMIN holds wallet permissions.
  const staff = async () => prisma.user.update({ where: { id: (await user()).id }, data: { role: 'ADMIN' } });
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
    const [requester, approver] = await Promise.all([staff(), staff()]);
    const adjustment = await wallet.requestAdjustment(requester.id, randomUUID(), {
      userId, amountMinor, direction: 'CREDIT', category: 'PROMOTIONAL', kind: 'GIFT', reason: 'Reviewed checkout test award', reference: randomUUID(),
    });
    await wallet.approveAdjustment(approver.id, adjustment.id);
  };
  const balance = (userId: string) => wallet.getSummary(userId, true);
  const buy = (userId: string, courseId: string, key = `wallet-${randomUUID()}`, expectedTotalMinor = PRICE_MINOR) =>
    payments.createCoursePayment(userId, { courseId, useWallet: true, expectedTotalMinor } as never, null, key);
  const paidWebhook = async (payment: Payment, providerPaymentId = randomUUID()) => {
    vi.mocked(provider.verifyWebhook).mockResolvedValueOnce({
      providerPaymentId, verifiedPaymentId: providerPaymentId, providerLinkId: payment.moyasarPaymentId ?? undefined,
      metadata: { paymentId: payment.id }, amount: Number(payment.amount), currency: 'SAR', status: 'paid',
    } as VerifiedWebhook);
    await payments.handleWebhook('e2e');
  };
  const gatewayEvent = async (payment: Payment, status: VerifiedWebhook['status'], eventType: string) => {
    vi.mocked(provider.verifyWebhook).mockResolvedValueOnce({
      providerPaymentId: randomUUID(), providerLinkId: payment.moyasarPaymentId ?? undefined, eventType,
      metadata: { paymentId: payment.id }, amount: Number(payment.amount), currency: 'SAR', status,
    } as VerifiedWebhook);
    await payments.handleWebhook('e2e');
  };
  /** 300 SAR from the wallet + 100 SAR by card, with 5% cashback on the card part. */
  const mixedOrder = async () => {
    await flags({ mixedSpendEnabled: true, providerFinalityVerified: true, cashbackEnabled: true });
    await setting('studentWallet.cashbackRateBps', 500);
    await setting('studentWallet.cashbackCapMinor', '100000');
    const [buyer, camp] = await Promise.all([user(), course()]);
    await grant(buyer.id, '30000');
    const { payment } = await buy(buyer.id, camp.id);
    return { buyer, camp, payment };
  };
  const holdOf = async (paymentId: string) => {
    const order = await prisma.studentWalletOrder.findUniqueOrThrow({ where: { paymentId } });
    return prisma.studentWalletHold.findUniqueOrThrow({ where: { id: order.holdId! } });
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

  it('buys a course fully from the wallet over HTTP: one debit, enrollment, invoice at sale value, no mentor share', async () => {
    const camp = await course();
    await grant(ownerId, '50000');
    const quote = await http().post('/api/payments/quote').set('Authorization', `Bearer ${ownerToken}`)
      .send({ courseId: camp.id, useWallet: true }).expect(200);
    expect(unwrap<{ funding: unknown }>(quote.body).funding).toEqual({ totalMinor: PRICE_MINOR, walletMinor: PRICE_MINOR, externalMinor: '0', eligible: true });

    const key = `wallet-${randomUUID()}`;
    const send = (body: Record<string, unknown>) => http().post('/api/payments/course').set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', key).send({ courseId: camp.id, useWallet: true, expectedTotalMinor: PRICE_MINOR, expectedWalletMinor: PRICE_MINOR, ...body });
    await send({ expectedWalletMinor: '39999' }).expect(409);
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
    // Approved financial policy (1.85.0, docs/finance/mentor-share-policy.md): the mentor's
    // share is a percentage of gateway cash only. A purchase funded entirely from the wallet
    // keeps the mentor attribution but earns no share and writes no mentor wallet entry.
    // (Written before 1.85.0, this assertion expected a credit and was never re-run on Postgres.)
    const stored = await prisma.payment.findUniqueOrThrow({ where: { id: first.id } });
    expect(stored.earningMentorId).toBe(mentorId);
    expect(Number(stored.mentorShareAmount)).toBe(0);
    expect(await prisma.walletTransaction.count({ where: { referenceId: first.id } })).toBe(0);
    expect((await wallet.reconcile(ownerId)).passed).toBe(true);
  });

  it('snapshots the current mentor when reassigned between preflight and wallet transaction', async () => {
    const [buyer, camp, nextMentor] = await Promise.all([
      user(), course(), prisma.user.create({ data: {
        email: `${randomUUID()}@mentor-audit.test`, fullName: 'Current mentor', role: 'MENTOR', status: 'ACTIVE',
      } }),
    ]);
    await grant(buyer.id, '50000');
    const runTransaction = wallet.transaction.bind(wallet);
    const transaction = vi.spyOn(wallet, 'transaction').mockImplementationOnce(async (work, tx, queueUserId) => {
      await prisma.course.update({ where: { id: camp.id }, data: { mentorId: nextMentor.id } });
      return runTransaction(work, tx, queueUserId);
    });
    try {
      const { payment } = await buy(buyer.id, camp.id);
      // The snapshot is the point of this test: attribution follows the mentor current
      // inside the wallet transaction, not the one read at preflight.
      expect(payment.earningMentorId).toBe(nextMentor.id);
      expect(payment.mentorSharePctSnapshot).not.toBeNull();
      // Fully wallet-funded ⇒ no share and no credit to either mentor (cash-only policy).
      // The credit-to-the-snapshot-mentor path is covered with cash by the policy suite below.
      expect(Number(payment.mentorShareAmount)).toBe(0);
      expect(await prisma.walletTransaction.count({ where: { referenceId: payment.id } })).toBe(0);
    } finally { transaction.mockRestore(); }
  });

  /*
   * ETRA mentor-share policy (approved business rule, docs/finance/mentor-share-policy.md):
   * the mentor earns `mentorSharePct` of the cash actually paid through a payment gateway,
   * never of the part paid from the ETRA wallet. Regression guard for the policy table.
   */
  describe('mentor share is a percentage of gateway cash only (policy table, 40%)', () => {
    const pricedCourse = async (price: number) => {
      const camp = await course();
      return prisma.course.update({ where: { id: camp.id }, data: { price } });
    };
    const mentorCredits = (paymentId: string) =>
      prisma.walletTransaction.findMany({ where: { referenceId: paymentId, wallet: { userId: mentorId } } });
    /** Pays the gateway part (if any) twice — a replayed webhook — and returns the stored payment. */
    const purchase = async (price: number, walletMinor: number, couponCode?: string) => {
      await flags({ mixedSpendEnabled: true, providerFinalityVerified: true });
      const [buyer, camp] = await Promise.all([user(), pricedCourse(price)]);
      if (walletMinor > 0) await grant(buyer.id, String(walletMinor));
      const totalMinor = String(Math.round(price * 100));
      const { payment } = walletMinor > 0
        ? await buy(buyer.id, camp.id, `wallet-${randomUUID()}`, totalMinor)
        : await payments.createCoursePayment(buyer.id, { courseId: camp.id, ...(couponCode ? { couponCode } : {}) } as never, null);
      if (payment.status !== 'PAID') {
        await paidWebhook(payment);
        await paidWebhook(payment);
      }
      return { buyer, camp, payment: await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } }) };
    };

    it.each([
      // order, cash, wallet (minor), expected mentor share
      [100, 100, 0, 40],
      [100, 0, 10_000, 0],
      [100, 70, 3_000, 28],
      [100, 50, 5_000, 20],
      [150, 100, 5_000, 40],
    ])('order %s SAR, cash %s SAR, wallet %s halalas ⇒ mentor share %s SAR', async (price, cash, walletMinor, expected) => {
      const { payment } = await purchase(price, walletMinor);
      expect(payment.status).toBe('PAID');
      expect(Number(payment.amount)).toBe(cash);
      expect(Number(payment.mentorShareAmount)).toBe(expected);
      const credits = await mentorCredits(payment.id);
      // Replayed webhook above: exactly one credit, never two.
      expect(credits.filter((entry) => entry.type === 'CREDIT')).toHaveLength(expected > 0 ? 1 : 0);
      if (expected > 0) expect(Number(credits[0]!.amount)).toBe(expected);
    });

    it('a coupon lowers the cash, so the share follows it: 100 − 20 = 80 by card ⇒ 32', async () => {
      const coupon = await prisma.coupon.create({ data: {
        code: `MENTOR${randomUUID().slice(0, 8).toUpperCase()}`, type: 'FIXED', value: 20, courseIds: [], maxPerUser: 5,
      } });
      const { payment } = await purchase(100, 0, coupon.code);
      expect(Number(payment.amount)).toBe(80);
      expect(Number(payment.mentorShareAmount)).toBe(32);
      expect((await mentorCredits(payment.id)).map((entry) => Number(entry.amount))).toEqual([32]);
    });

    it('settlement retries never credit twice (unique ledger key)', async () => {
      const { payment } = await purchase(100, 3_000);
      await prisma.payment.update({ where: { id: payment.id }, data: { settlementPending: true, settlementRetryAt: new Date(0) } });
      await payments.retryPendingSettlements();
      await paidWebhook(payment);
      expect((await mentorCredits(payment.id)).filter((entry) => entry.type === 'CREDIT')).toHaveLength(1);
    });

    it.each([
      [100, 0, 40],
      [100, 3_000, 28],
    ])('a full refund reverses exactly the credited share once (order %s, wallet %s ⇒ −%s)', async (price, walletMinor, share) => {
      const { payment } = await purchase(price, walletMinor);
      await refundByAdmin(payment);
      await refundByAdmin(payment).catch(() => undefined);
      const entries = await mentorCredits(payment.id);
      expect(entries.filter((entry) => entry.type === 'CREDIT').map((entry) => Number(entry.amount))).toEqual([share]);
      expect(entries.filter((entry) => entry.type === 'DEBIT').map((entry) => Number(entry.amount))).toEqual([share]);
    });

    it('a full-wallet refund has no mentor entry to reverse', async () => {
      const { payment } = await purchase(100, 10_000);
      await refundByAdmin(payment);
      expect(await mentorCredits(payment.id)).toEqual([]);
    });
  });

  it('settles a personal ambassador coupon with wallet funding and keeps referrals separate', async () => {
    const [buyer, marketer, camp] = await Promise.all([user(), user(), course()]);
    await prisma.user.update({ where: { id: marketer.id }, data: { role: 'AMBASSADOR' } });
    await prisma.ambassadorApplication.create({ data: {
      userId: buyer.id, fullName: buyer.fullName, email: buyer.email,
      channels: 'Student community', motivation: 'Approved student ambassador', status: 'APPROVED',
    } });
    const profiles = await Promise.all([buyer, marketer].map(({ id }) =>
      prisma.ambassadorProfile.create({ data: { userId: id, code: `ETRA${randomUUID().slice(0, 8).toUpperCase()}` } }),
    ));
    const coupon = await app.get(AmbassadorDiscountService).ensureForActiveMember(buyer.id);
    expect(coupon).not.toBeNull();
    await grant(buyer.id, '40000');

    const input = { courseId: camp.id, couponCode: coupon!.code, useWallet: true };
    const quote = await payments.quote(buyer.id, input);
    expect(quote).toMatchObject({ total: 300, couponDiscount: 100, funding: { walletMinor: '30000', externalMinor: '0' } });
    const { payment } = await payments.createCoursePayment(buyer.id, {
      ...input, ambassadorCode: profiles[1]!.code, expectedTotalMinor: '30000', expectedWalletMinor: '30000',
    }, null, `wallet-${randomUUID()}`);
    expect(payment).toMatchObject({ status: 'PAID', provider: 'WALLET', ambassadorCode: null });
    expect(createAtGateway).not.toHaveBeenCalled();
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '10000' });
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { paymentId: payment.id } });
    expect([invoice.subtotal, invoice.discountAmount, invoice.total].map(Number)).toEqual([400, 100, 300]);
    expect(await prisma.ambassadorSale.count({ where: { paymentId: payment.id } })).toBe(0);
    expect(await prisma.couponRedemption.count({ where: { paymentId: payment.id } })).toBe(1);

    await refundByAdmin(payment);
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '40000' });
    expect((await enrollment(buyer.id, camp.id))?.status).toBe('CANCELLED');
    expect(await prisma.ambassadorSale.count({ where: { paymentId: payment.id } })).toBe(0);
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
    expect((await payments.quote(buyer.id, { courseId: camp.id, useWallet: true })).funding).toMatchObject({ eligible: false, reason: 'MIXED_WALLET_DISABLED', availableMinor: '30000' });
    await expect(buy(buyer.id, camp.id)).rejects.toThrow('MIXED_WALLET_DISABLED');
    expect(await prisma.payment.count({ where: { userId: buyer.id } })).toBe(0);
    const { payment } = await payments.createCoursePayment(buyer.id, { courseId: camp.id } as never, null);
    expect(payment).toMatchObject({ status: 'PENDING', provider: 'STREAMPAY' });
    expect(Number(payment.amount)).toBe(400);
    expect(payment.metadata).not.toHaveProperty('studentWalletOrderId');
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

  it('keeps the wallet available until card success, debits once and awards cashback on cash only', async () => {
    await flags({ mixedSpendEnabled: true, providerFinalityVerified: true, cashbackEnabled: true });
    await setting('studentWallet.cashbackRateBps', 500);
    await setting('studentWallet.cashbackCapMinor', '100000');
    const [buyer, camp] = await Promise.all([user(), course()]);
    await grant(buyer.id, '30000');

    const { payment } = await buy(buyer.id, camp.id);
    expect(payment).toMatchObject({ status: 'PENDING', provider: 'STREAMPAY' });
    expect(Number(payment.amount)).toBe(100);
    expect(createAtGateway).toHaveBeenCalledWith(expect.objectContaining({ amount: 100 }));
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '30000', reservedMinor: '0' });
    expect(await journals(buyer.id, 'HOLD')).toBe(0);
    expect(await enrollment(buyer.id, camp.id)).toBeNull();

    await gatewayEvent(payment, 'failed', 'PAYMENT_FAILED');
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '30000', reservedMinor: '0', totalSpentMinor: '0' });
    expect(await enrollment(buyer.id, camp.id)).toBeNull();

    await paidWebhook(payment);
    await paidWebhook(payment);
    expect((await enrollment(buyer.id, camp.id))?.status).toBe('ACTIVE');
    expect(await journals(buyer.id, 'PURCHASE')).toBe(1);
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

  it('sends only SAR 60.99 to the gateway for a SAR 85.99 checkout with SAR 25 wallet credit', async () => {
    await flags({ mixedSpendEnabled: true, providerFinalityVerified: true });
    const [buyer, camp] = await Promise.all([user(), course()]);
    await prisma.course.update({ where: { id: camp.id }, data: { price: '85.99' } });
    await grant(buyer.id, '2500');

    const { funding } = await payments.quote(buyer.id, { courseId: camp.id, useWallet: true });
    expect(funding).toMatchObject({ eligible: true, totalMinor: '8599', walletMinor: '2500', externalMinor: '6099' });

    const { payment } = await payments.createCoursePayment(buyer.id, {
      courseId: camp.id,
      useWallet: true,
      expectedTotalMinor: '8599',
      expectedWalletMinor: '2500',
    }, null, `wallet-${randomUUID()}`);

    expect(createAtGateway).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ amount: 60.99 }));
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '2500', reservedMinor: '0' });
    await paidWebhook(payment);
    expect(await balance(buyer.id)).toMatchObject({ reservedMinor: '0', totalSpentMinor: '2500' });
  });

  it('uses as much wallet balance as the card minimum allows and rejects an outdated split', async () => {
    await flags({ mixedSpendEnabled: true, providerFinalityVerified: true });
    const [buyer, camp] = await Promise.all([user(), course()]);
    await grant(buyer.id, '39950');
    const { funding } = await payments.quote(buyer.id, { courseId: camp.id, useWallet: true });
    expect(funding).toMatchObject({ eligible: true, totalMinor: '40000', walletMinor: '39900', externalMinor: '100' });

    const key = `wallet-${randomUUID()}`;
    const input = { courseId: camp.id, useWallet: true, expectedTotalMinor: PRICE_MINOR };
    await expect(payments.createCoursePayment(buyer.id, { ...input, expectedWalletMinor: '39000' }, null, key))
      .rejects.toThrow('WALLET_FUNDING_CHANGED');
    expect(createAtGateway).not.toHaveBeenCalled();
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '39950', reservedMinor: '0' });

    const { payment } = await payments.createCoursePayment(buyer.id, { ...input, expectedWalletMinor: '39900' }, null, key);
    expect(createAtGateway).toHaveBeenCalledWith(expect.objectContaining({ amount: 1 }));
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '39950', reservedMinor: '0' });
    await paidWebhook(payment);
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '50', reservedMinor: '0', totalSpentMinor: '39900' });
    expect((await enrollment(buyer.id, camp.id))?.status).toBe('ACTIVE');
  });

  it('quote advertises the cashback the purchase will earn, honouring per-course rules and the wallet portion', async () => {
    const [buyer, camp, other] = await Promise.all([user(), course(), course()]);
    // Disabled: the buyer is promised nothing.
    expect((await payments.quote(buyer.id, { courseId: camp.id })).cashback).toBeUndefined();

    await flags({ cashbackEnabled: true });
    await setting('studentWallet.cashbackRateBps', 500);
    await setting('studentWallet.cashbackCapMinor', '100000');
    await setting('studentWallet.cashbackDelayDays', 7);
    // General 5% of 400 SAR = 20 SAR; the per-course rule lifts the first course to 10%, capped at 30 SAR.
    expect((await payments.quote(buyer.id, { courseId: camp.id })).cashback).toEqual({ rateBps: 500, awardMinor: '2000', capMinor: '100000', delayDays: 7 });
    await setting('studentWallet.cashbackCourseOverrides', [{ courseId: camp.id, rateBps: 1000, capMinor: '3000' }]);
    expect((await payments.quote(buyer.id, { courseId: camp.id })).cashback).toEqual({ rateBps: 1000, awardMinor: '3000', capMinor: '3000', delayDays: 7 });
    expect((await payments.quote(buyer.id, { courseId: other.id })).cashback?.rateBps).toBe(500);

    // Excluded courses and accounts outside the rollout see no promise.
    await setting('studentWallet.cashbackExcludedCourseIds', [other.id]);
    expect((await payments.quote(buyer.id, { courseId: other.id })).cashback).toBeUndefined();
    await setting('studentWallet.cashbackExcludedCourseIds', []);
    await setting('studentWallet.allowlist', [randomUUID()]);
    expect((await payments.quote(buyer.id, { courseId: camp.id })).cashback).toBeUndefined();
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

  // ─────────────── 1.46.1: provider finality and out-of-order events ───────────────

  it('a refund that overtakes success leaves the wallet untouched and never grants access', async () => {
    const { buyer, camp, payment } = await mixedOrder();
    await gatewayEvent(payment, 'refunded', 'PAYMENT_REFUNDED');
    const refunded = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(refunded).toMatchObject({ status: 'REFUNDED', settlementPending: false, checkoutKey: null });
    expect((refunded.metadata as Record<string, unknown>).refundedBeforeSettlementAt).toBeTruthy();
    expect(await prisma.studentWalletOrder.findUniqueOrThrow({ where: { paymentId: payment.id } })).toMatchObject({ status: 'LATE_PAYMENT_REFUNDED', holdId: null });

    await paidWebhook(payment);
    await gatewayEvent(payment, 'refunded', 'PAYMENT_REFUNDED');
    expect(await enrollment(buyer.id, camp.id)).toBeNull();
    expect(await journals(buyer.id, 'PURCHASE')).toBe(0);
    expect(await balance(buyer.id)).toMatchObject({ reservedMinor: '0', availableMinor: '30000' });
    expect(await prisma.notification.count({ where: { dedupeKey: { startsWith: `payment:${payment.id}:refunded-before-settlement:` } } })).toBeGreaterThan(0);
  });

  it('the same out-of-order refund on an ordinary card payment no longer leaves it payable', async () => {
    await flags({ visible: false, creditsEnabled: false, spendEnabled: false });
    const [buyer, camp] = await Promise.all([user(), course()]);
    const { payment } = await payments.createCoursePayment(buyer.id, { courseId: camp.id } as never, null);
    await gatewayEvent(payment, 'refunded', 'PAYMENT_REFUNDED');
    await paidWebhook(payment);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('REFUNDED');
    expect(await enrollment(buyer.id, camp.id)).toBeNull();
  });

  it('a success for a wallet order whose share is not reserved is escalated once, without access or a loop', async () => {
    const { buyer, camp, payment } = await mixedOrder();
    await prisma.studentWalletOrder.update({ where: { paymentId: payment.id }, data: { status: 'REFUND_REVIEW' } });
    await paidWebhook(payment);
    await paidWebhook(payment);
    expect(await enrollment(buyer.id, camp.id)).toBeNull();
    const after = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(after.status).toBe('PENDING');
    expect((after.metadata as Record<string, unknown>).walletSettlementReviewAt).toBeTruthy();
    expect(await journals(buyer.id, 'CAPTURE')).toBe(0);
  });

  it('refunds only the card charge when two mixed checkouts compete for the same balance', async () => {
    const { buyer, payment, camp } = await mixedOrder();
    const otherCamp = await course();
    const other = await buy(buyer.id, otherCamp.id);
    const inspect = vi.spyOn(provider as Required<IPaymentProvider>, 'inspectPayment').mockResolvedValueOnce({
      id: 'second-attempt', status: 'SUCCEEDED', amountMinor: 10_000n, refundedMinor: 0n,
    });
    refundAtGateway.mockResolvedValueOnce({ confirmed: true });

    await paidWebhook(payment);
    await paidWebhook(other.payment, 'second-attempt');
    await paidWebhook(other.payment, 'second-attempt');
    await gatewayEvent(other.payment, 'refunded', 'PAYMENT_REFUNDED');

    expect(inspect).toHaveBeenCalledWith('second-attempt');
    expect(refundAtGateway).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ amount: 100, verifiedPaymentId: 'second-attempt' }));
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: other.payment.id } })).toMatchObject({ status: 'REFUNDED', settlementPending: false, checkoutKey: null });
    expect(await prisma.invoice.count({ where: { paymentId: other.payment.id } })).toBe(0);
    expect(await enrollment(buyer.id, otherCamp.id)).toBeNull();
    expect((await enrollment(buyer.id, camp.id))?.status).toBe('ACTIVE');
    expect(await journals(buyer.id, 'PURCHASE')).toBe(1);
    expect(await journals(buyer.id, 'REFUND')).toBe(0);
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '0', reservedMinor: '0', totalSpentMinor: '30000' });
    expect((await wallet.reconcile(buyer.id)).passed).toBe(true);
  });

  it('reconciles an ambiguous card refund without sending it twice or later debiting the wallet', async () => {
    const { buyer, camp, payment } = await mixedOrder();
    await wallet.spend({ userId: buyer.id, amountMinor: '5000', sourceId: randomUUID(), businessKey: randomUUID() });
    const inspect = vi.spyOn(provider as Required<IPaymentProvider>, 'inspectPayment');
    const paid = { id: 'refund-attempt', status: 'SUCCEEDED', amountMinor: 10_000n, refundedMinor: 0n };
    inspect.mockResolvedValueOnce(paid).mockResolvedValueOnce(paid)
      .mockResolvedValueOnce({ ...paid, status: 'REFUNDED', refundedMinor: 10_000n });
    refundAtGateway.mockRejectedValueOnce(new Error('lost refund response'));

    await paidWebhook(payment, 'refund-attempt');
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'PENDING', settlementPending: true });
    await grant(buyer.id, '5000');
    await paidWebhook(payment, 'refund-attempt');
    expect(await enrollment(buyer.id, camp.id)).toBeNull();
    await prisma.payment.update({ where: { id: payment.id }, data: { settlementRetryAt: new Date(0) } });
    await payments.retryPendingSettlements();

    expect(refundAtGateway).toHaveBeenCalledTimes(1);
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'REFUNDED', settlementPending: false });
    expect(await balance(buyer.id)).toMatchObject({ availableMinor: '30000', reservedMinor: '0', totalSpentMinor: '5000' });
    expect(await enrollment(buyer.id, camp.id)).toBeNull();
  });

  describe('gateway partial refunds (cumulative, provider is the source of truth)', () => {
    const PROVIDER_PAYMENT = 'sp-payment-1';
    /** Paid with a verified provider payment id, as a real StreamPay success carries. */
    const paidVerified = async () => {
      const order = await mixedOrder();
      vi.mocked(provider.verifyWebhook).mockResolvedValueOnce({
        providerPaymentId: PROVIDER_PAYMENT, verifiedPaymentId: PROVIDER_PAYMENT, providerLinkId: order.payment.moyasarPaymentId ?? undefined,
        metadata: { paymentId: order.payment.id }, amount: 100, currency: 'SAR', status: 'paid',
      } as VerifiedWebhook);
      await payments.handleWebhook('e2e');
      return order;
    };
    const inspect = () => vi.spyOn(provider as Required<IPaymentProvider>, 'inspectPayment');
    const refundedSoFar = (refundedMinor: bigint) =>
      inspect().mockResolvedValue({ id: PROVIDER_PAYMENT, status: 'PARTIALLY_REFUNDED', amountMinor: 10_000n, refundedMinor });
    const award = (paymentId: string) => prisma.studentWalletCashbackAward.findFirstOrThrow({ where: { sourceId: `payment:${paymentId}:cashback` } });
    const meta = async (paymentId: string) => (await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).metadata as Record<string, unknown>;

    it('withdraws cashback in proportion to the cumulative refund, ignoring duplicates and out-of-order events', async () => {
      const { buyer, payment } = await paidVerified();
      expect(await balance(buyer.id)).toMatchObject({ pendingMinor: '500' });
      refundedSoFar(5_000n); // 50 of the 100 SAR card part
      await gatewayEvent(payment, 'pending', 'PAYMENT_PARTIALLY_REFUNDED');
      expect(await balance(buyer.id)).toMatchObject({ pendingMinor: '250' });
      await gatewayEvent(payment, 'pending', 'PAYMENT_PARTIALLY_REFUNDED'); // duplicate
      refundedSoFar(3_000n); // stale read / out-of-order lower level
      await gatewayEvent(payment, 'pending', 'PAYMENT_PARTIALLY_REFUNDED');
      expect(await balance(buyer.id)).toMatchObject({ pendingMinor: '250' });
      refundedSoFar(7_500n); // cumulative: entitlement 5% of 25 SAR = 125
      await gatewayEvent(payment, 'pending', 'PAYMENT_PARTIALLY_REFUNDED');
      expect(await balance(buyer.id)).toMatchObject({ pendingMinor: '125' });
      expect(await award(payment.id)).toMatchObject({ reversedMinor: 375n, recoveryMinor: 0n, status: 'PENDING' });
      expect(await meta(payment.id)).toMatchObject({ gatewayRefundedMinor: '7500' });
      expect((await meta(payment.id)).gatewayRefundSyncNeededAt).toBeUndefined();
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('PAID');
      expect((await wallet.reconcile(buyer.id)).passed).toBe(true);
    });

    it('records spent reward as recovery, never a negative balance', async () => {
      const { buyer, payment } = await paidVerified();
      const lot = await prisma.studentWalletLot.findFirstOrThrow({ where: { sourceId: `payment:${payment.id}:cashback` } });
      await prisma.studentWalletLot.update({ where: { id: lot.id }, data: { availableAt: new Date(Date.now() - 1000) } });
      await wallet.maturePendingLot(lot.id);
      await wallet.spend({ userId: buyer.id, amountMinor: '450', sourceId: randomUUID(), businessKey: randomUUID() });
      expect(await balance(buyer.id)).toMatchObject({ availableMinor: '50', pendingMinor: '0' });
      refundedSoFar(8_000n); // entitlement 5% of 20 SAR = 100 → withdraw 400, only 50 left unspent
      await gatewayEvent(payment, 'pending', 'PAYMENT_PARTIALLY_REFUNDED');
      expect(await balance(buyer.id)).toMatchObject({ availableMinor: '0', pendingMinor: '0' });
      expect(await award(payment.id)).toMatchObject({ reversedMinor: 400n, recoveryMinor: 350n });
      expect((await wallet.reconcile(buyer.id)).passed).toBe(true);
    });

    it('a provider read failure keeps the reward frozen until a later sync succeeds', async () => {
      const { buyer, payment } = await paidVerified();
      inspect().mockRejectedValue(new Error('timeout'));
      await gatewayEvent(payment, 'pending', 'PAYMENT_PARTIALLY_REFUNDED');
      expect((await meta(payment.id)).gatewayRefundSyncNeededAt).toBeTruthy();
      const lot = await prisma.studentWalletLot.findFirstOrThrow({ where: { sourceId: `payment:${payment.id}:cashback` } });
      await prisma.studentWalletLot.update({ where: { id: lot.id }, data: { availableAt: new Date(Date.now() - 1000) } });
      await wallet.maturePendingLot(lot.id);
      expect(await balance(buyer.id)).toMatchObject({ pendingMinor: '500', availableMinor: '0' });

      refundedSoFar(5_000n);
      await payments.syncPendingGatewayRefunds();
      expect((await meta(payment.id)).gatewayRefundSyncNeededAt).toBeUndefined();
      expect(await balance(buyer.id)).toMatchObject({ pendingMinor: '250' });
    });

    it('a cumulative refund reaching the whole payment takes the full refund path once', async () => {
      const { buyer, camp, payment } = await paidVerified();
      refundedSoFar(10_000n);
      await gatewayEvent(payment, 'pending', 'PAYMENT_PARTIALLY_REFUNDED');
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('REFUNDED');
      expect((await enrollment(buyer.id, camp.id))?.status).toBe('CANCELLED');
      expect(await balance(buyer.id)).toMatchObject({ availableMinor: '30000', pendingMinor: '0' });
      expect(await award(payment.id)).toMatchObject({ status: 'REVERSED', reversedMinor: 500n });
      expect(await journals(buyer.id, 'REFUND')).toBe(1);
      expect(refundAtGateway).not.toHaveBeenCalled();
    });
  });

  it('keeps cashback pending while its LIVE bootcamp is still refundable, then matures once it starts', async () => {
    await flags({ mixedSpendEnabled: true, providerFinalityVerified: true, cashbackEnabled: true });
    await setting('studentWallet.cashbackRateBps', 500);
    await setting('studentWallet.cashbackCapMinor', '100000');
    const buyer = await user();
    const camp = await prisma.course.create({ data: { title: 'Live wallet camp', slug: `live-wallet-${randomUUID()}`, price: 400, isFree: false,
      status: 'PUBLISHED', kind: 'BOOTCAMP', deliveryMode: 'LIVE', mentorId, startsAt: new Date(Date.now() + 30 * 86_400_000), endsAt: new Date(Date.now() + 60 * 86_400_000) } });
    await grant(buyer.id, '30000');
    const { payment } = await buy(buyer.id, camp.id);
    await paidWebhook(payment);
    const due = async () => {
      const lot = await prisma.studentWalletLot.findFirstOrThrow({ where: { sourceId: `payment:${payment.id}:cashback` } });
      await prisma.studentWalletLot.update({ where: { id: lot.id }, data: { availableAt: new Date(Date.now() - 1000) } });
      await wallet.maturePendingLot(lot.id);
      return prisma.studentWalletLot.findUniqueOrThrow({ where: { id: lot.id } });
    };
    // Postponed or not yet started: the purchase is still refundable, so the reward waits a day.
    expect((await due()).availableAt.getTime()).toBeGreaterThan(Date.now());
    expect(await balance(buyer.id)).toMatchObject({ pendingMinor: '500', availableMinor: '0' });
    await prisma.course.update({ where: { id: camp.id }, data: { startsAt: new Date(Date.now() - 86_400_000) } });
    await due();
    expect(await balance(buyer.id)).toMatchObject({ pendingMinor: '0', availableMinor: '500' });
  });

  it('forfeits cashback once when it can no longer be paid at settlement, instead of retrying forever', async () => {
    const buyer = await user();
    await flags({ cashbackEnabled: false });
    const sourceId = `payment:${randomUUID()}:cashback`;
    const award = () => wallet.awardCashback({ userId: buyer.id, sourceId, businessKey: sourceId, eligibleExternalMinor: '10000', rateBps: 500,
      reason: 'كاش باك اختبار', availableAt: new Date(Date.now() + 7 * 86_400_000) });
    expect(await award()).toBeNull();
    await flags({ cashbackEnabled: true });
    // Turning cashback back on later never pays an old purchase at its stale rate.
    expect(await award()).toBeNull();
    expect(await prisma.studentWalletAudit.count({ where: { userId: buyer.id, action: 'CASHBACK_FORFEITED' } })).toBe(1);
    expect(await balance(buyer.id)).toMatchObject({ pendingMinor: '0', availableMinor: '0' });
  });

  it('matures cashback normally while the purchase still stands', async () => {
    const { buyer, payment } = await mixedOrder();
    await paidWebhook(payment);
    const lot = await prisma.studentWalletLot.findFirstOrThrow({ where: { sourceId: `payment:${payment.id}:cashback` } });
    await prisma.studentWalletLot.update({ where: { id: lot.id }, data: { availableAt: new Date(Date.now() - 1000) } });
    await wallet.maturePendingLot(lot.id);
    expect(await balance(buyer.id)).toMatchObject({ pendingMinor: '0', availableMinor: '500' });
  });

  describe('legacy hold finality review', () => {
    const legacyMixedOrder = async () => {
      const checkout = await mixedOrder();
      const order = await prisma.studentWalletOrder.findUniqueOrThrow({ where: { paymentId: checkout.payment.id } });
      const hold = await wallet.reserve({ userId: checkout.buyer.id, amountMinor: order.walletMinor,
        sourceId: order.id, businessKey: `order:${order.id}:reserve` });
      await prisma.studentWalletOrder.update({ where: { id: order.id }, data: { holdId: hold.holdId, status: 'RESERVED' } });
      return checkout;
    };
    const inspect = () => vi.spyOn(provider as Required<IPaymentProvider>, 'inspectPaymentLink');
    const list = () => vi.spyOn(provider as Required<IPaymentProvider>, 'listLinkPayments');
    const dayLater = () => new Date(Date.now() + 25 * 3_600_000);
    const finality = async (paymentId: string) =>
      ((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).metadata as { walletFinality?: { state: string } }).walletFinality?.state;
    // Each case reviews only its own hold: park holds left reserved by earlier cases.
    beforeEach(() => prisma.studentWalletHold.updateMany({ where: { status: 'RESERVED' }, data: { nextReviewAt: new Date('2099-01-01') } }));

    it('an attempt still processing keeps the hold and reschedules a short review', async () => {
      const { payment } = await legacyMixedOrder();
      inspect().mockResolvedValueOnce({ status: 'INACTIVE', validUntil: null, amountCollected: 0 });
      list().mockResolvedValueOnce([{ id: 'a', status: 'PROCESSING', amountMinor: 10_000n }]);
      const now = dayLater();
      await payments.reviewWalletHolds(now);
      expect(await finality(payment.id)).toBe('IN_FLIGHT');
      const hold = await holdOf(payment.id);
      expect(hold.status).toBe('RESERVED');
      expect(hold.nextReviewAt.getTime()).toBe(now.getTime() + 15 * 60_000);
    });

    it('a quiet closed link becomes only a release candidate: escalated, never released', async () => {
      const { buyer, payment } = await legacyMixedOrder();
      const closedAt = new Date(Date.now() - 30 * 3_600_000);
      await prisma.payment.update({ where: { id: payment.id }, data: { linkDeactivatedAt: closedAt } });
      inspect().mockResolvedValueOnce({ status: 'INACTIVE', validUntil: null, amountCollected: 0 });
      list().mockResolvedValueOnce([{ id: 'a', status: 'FAILED', amountMinor: 10_000n }]);
      await payments.reviewWalletHolds(dayLater());
      expect(await finality(payment.id)).toBe('RELEASE_CANDIDATE');
      expect((await holdOf(payment.id)).status).toBe('RESERVED');
      expect(await balance(buyer.id)).toMatchObject({ reservedMinor: '30000' });
      const hold = await holdOf(payment.id);
      expect(await prisma.notification.count({ where: { dedupeKey: { startsWith: `wallet-hold:${hold.id}:RELEASE_CANDIDATE:` } } })).toBeGreaterThan(0);
    });

    it('a provider read failure is UNKNOWN and escalated, never treated as failure', async () => {
      const { payment } = await legacyMixedOrder();
      inspect().mockRejectedValueOnce(new Error('timeout'));
      list().mockResolvedValueOnce([]);
      await payments.reviewWalletHolds(dayLater());
      expect(await finality(payment.id)).toBe('UNKNOWN');
      expect((await holdOf(payment.id)).status).toBe('RESERVED');
    });

    it('a collected payment found during review settles once through the normal path', async () => {
      const { buyer, camp, payment } = await legacyMixedOrder();
      inspect().mockResolvedValueOnce({ status: 'COMPLETED', validUntil: null, amountCollected: 100 });
      list().mockResolvedValueOnce([{ id: 'paid-attempt', status: 'SUCCEEDED', amountMinor: 10_000n }]);
      vi.spyOn(provider as Required<IPaymentProvider>, 'fetchLinkPayment').mockResolvedValueOnce({
        providerPaymentId: 'paid-attempt', verifiedPaymentId: 'paid-attempt', status: 'paid', amount: 100, currency: 'SAR',
        metadata: {}, eventType: 'GATEWAY_RECONCILIATION', providerLinkId: payment.moyasarPaymentId ?? undefined,
      });
      await payments.reviewWalletHolds(dayLater());
      expect(await finality(payment.id)).toBe('COLLECTED');
      expect((await enrollment(buyer.id, camp.id))?.status).toBe('ACTIVE');
      expect((await holdOf(payment.id)).status).toBe('CAPTURED');
      expect(await journals(buyer.id, 'CAPTURE')).toBe(1);
    });
  });
});
