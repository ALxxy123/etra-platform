import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { Payment, User } from '@prisma/client';
import type { AuthUser } from '@etra/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { WalletReviewsService } from '../src/modules/payments/wallet-reviews.service';
import { PAYMENT_PROVIDER, type IPaymentProvider, type VerifiedWebhook } from '../src/modules/payments/providers/payment-provider.interface';
import { StudentWalletService } from '../src/modules/student-wallet/student-wallet.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema } from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;

/**
 * Two-person hold releases and late-payment refunds on a real PostgreSQL. Only the
 * payment provider's network calls are replaced.
 */
describeE2E('wallet hold release and late-payment refund reviews (database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let payments: PaymentsService;
  let reviews: WalletReviewsService;
  let wallet: StudentWalletService;
  let provider: Required<IPaymentProvider>;
  let refundAtGateway: MockInstance<IPaymentProvider['refund']>;
  let alice: AuthUser; let bob: AuthUser; let carol: AuthUser;

  // Wallet requesters and approvers are staff; only ADMIN holds wallet permissions.
  const staff = async () => prisma.user.update({ where: { id: (await user()).id }, data: { role: 'ADMIN' } });
  const user = (role: 'STUDENT' | 'ADMIN' = 'STUDENT') =>
    prisma.user.create({ data: { email: `${randomUUID()}@review.test`, fullName: `Review ${role}`, role, status: 'ACTIVE' } });
  const asActor = (row: User): AuthUser => ({ id: row.id, email: row.email, role: row.role } as AuthUser);
  const setting = (key: string, value: unknown) => prisma.setting.upsert({
    where: { key }, create: { key, value: value as never, group: 'studentWallet' }, update: { value: value as never },
  });
  const grant = async (userId: string, amountMinor: string) => {
    const [requester, approver] = await Promise.all([staff(), staff()]);
    const request = await wallet.requestAdjustment(requester.id, randomUUID(), {
      userId, amountMinor, direction: 'CREDIT', category: 'PROMOTIONAL', kind: 'GIFT', reason: 'Review test funding', reference: randomUUID(),
    });
    await wallet.approveAdjustment(approver.id, request.id);
  };
  /** Legacy mixed order created before wallet debit moved to card settlement. */
  const mixedOrder = async () => {
    const [student, camp] = await Promise.all([user(), prisma.course.create({ data: {
      title: 'Review camp', slug: `review-${randomUUID()}`, price: 400, isFree: false, status: 'PUBLISHED', deliveryMode: 'RECORDED',
    } })]);
    await grant(student.id, '30000');
    const { payment } = await payments.createCoursePayment(student.id, { courseId: camp.id, useWallet: true, expectedTotalMinor: '40000' } as never, null, `review-${randomUUID()}`);
    const pending = await prisma.studentWalletOrder.findUniqueOrThrow({ where: { paymentId: payment.id } });
    const hold = await wallet.reserve({ userId: student.id, amountMinor: pending.walletMinor,
      sourceId: pending.id, businessKey: `order:${pending.id}:reserve` });
    const order = await prisma.studentWalletOrder.update({ where: { id: pending.id }, data: { holdId: hold.holdId, status: 'RESERVED' } });
    return { student, camp, payment, order, holdId: order.holdId! };
  };
  const closedQuietly = () => {
    vi.mocked(provider.inspectPaymentLink).mockResolvedValue({ status: 'INACTIVE', validUntil: null, amountCollected: 0 });
    vi.mocked(provider.listLinkPayments).mockResolvedValue([{ id: 'attempt-1', status: 'FAILED', amountMinor: 10_000n }]);
  };
  const deactivate = (paymentId: string) =>
    prisma.payment.update({ where: { id: paymentId }, data: { linkDeactivatedAt: new Date(Date.now() - 30 * 3_600_000) } });
  const paidWebhook = async (payment: Payment) => {
    vi.mocked(provider.verifyWebhook).mockResolvedValueOnce({
      providerPaymentId: 'late-attempt', verifiedPaymentId: 'late-attempt', providerLinkId: payment.moyasarPaymentId ?? undefined,
      metadata: { paymentId: payment.id }, amount: Number(payment.amount), currency: 'SAR', status: 'paid',
    } as VerifiedWebhook);
    await payments.handleWebhook('e2e');
  };
  const summary = (userId: string) => wallet.getSummary(userId, true);
  const enrollment = (studentId: string, courseId: string) =>
    prisma.enrollment.findUnique({ where: { studentId_courseId: { studentId, courseId } } });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    payments = app.get(PaymentsService);
    reviews = app.get(WalletReviewsService);
    wallet = app.get(StudentWalletService);
    provider = app.get(PAYMENT_PROVIDER);
    vi.spyOn(provider, 'createPayment').mockImplementation(async () => {
      const id = randomUUID();
      return { providerPaymentId: id, paymentUrl: `https://provider.test/${id}` };
    });
    refundAtGateway = vi.spyOn(provider, 'refund').mockResolvedValue({});
    vi.spyOn(provider, 'verifyWebhook').mockRejectedValue(new Error('set per test'));
    vi.spyOn(provider, 'inspectPaymentLink');
    vi.spyOn(provider, 'listLinkPayments');
    vi.spyOn(provider, 'inspectPayment');
    [alice, bob, carol] = (await Promise.all([user('ADMIN'), user('ADMIN'), user('ADMIN')])).map(asActor) as [AuthUser, AuthUser, AuthUser];
  }, 180_000);

  beforeEach(async () => {
    refundAtGateway.mockReset().mockResolvedValue({});
    for (const flag of ['visible', 'creditsEnabled', 'spendEnabled', 'mixedSpendEnabled', 'providerFinalityVerified', 'holdReleaseEnabled', 'latePaymentRefundEnabled'])
      await setting(`studentWallet.${flag}`, true);
    await setting('studentWallet.cashbackEnabled', false);
    await setting('studentWallet.allowlist', []);
  });

  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); });

  it('stays off until its policy flag is approved', async () => {
    const { holdId } = await mixedOrder();
    await setting('studentWallet.holdReleaseEnabled', false);
    await expect(reviews.requestHoldRelease(alice, holdId, 'Link closed with no payment')).rejects.toThrow('HOLD_RELEASE_TOOL_DISABLED');
  });

  it('refuses a release request unless fresh provider evidence is a release candidate', async () => {
    const { payment, holdId } = await mixedOrder();
    // Deactivated, but an attempt is still processing.
    vi.mocked(provider.inspectPaymentLink).mockResolvedValue({ status: 'INACTIVE', validUntil: null, amountCollected: 0 });
    vi.mocked(provider.listLinkPayments).mockResolvedValue([{ id: 'a', status: 'PROCESSING', amountMinor: 10_000n }]);
    await deactivate(payment.id);
    await expect(reviews.requestHoldRelease(alice, holdId, 'Link closed with no payment')).rejects.toThrow('FINALITY_IN_FLIGHT');
    // Closed recently (no webhook, link disabled) is still not enough.
    vi.mocked(provider.listLinkPayments).mockResolvedValue([]);
    await prisma.payment.update({ where: { id: payment.id }, data: { linkDeactivatedAt: new Date() } });
    await expect(reviews.requestHoldRelease(alice, holdId, 'Link closed with no payment')).rejects.toThrow('FINALITY_QUIET');
    // A provider read failure is UNKNOWN and stays under review.
    vi.mocked(provider.inspectPaymentLink).mockRejectedValue(new Error('timeout'));
    await expect(reviews.requestHoldRelease(alice, holdId, 'Link closed with no payment')).rejects.toThrow('FINALITY_UNKNOWN');
    expect(await prisma.studentWalletReview.count({ where: { targetId: holdId } })).toBe(0);
  });

  it('releases only with an independent second approver, once, and returns the share to the wallet', async () => {
    const { student, payment, order, holdId } = await mixedOrder();
    await deactivate(payment.id); closedQuietly();
    const review = await reviews.requestHoldRelease(alice, holdId, 'Link closed 30h ago, only a failed attempt');
    await expect(reviews.requestHoldRelease(bob, holdId, 'Duplicate request for the same hold')).rejects.toThrow('REVIEW_ALREADY_OPEN_OR_DONE');
    await expect(reviews.approve(alice, review.id, 'Self approval attempt')).rejects.toThrow('INDEPENDENT_APPROVAL_REQUIRED');
    await expect(reviews.approve(asActor(student), review.id, 'Student approval attempt')).rejects.toThrow('INDEPENDENT_APPROVAL_REQUIRED');

    const approved = await reviews.approve(bob, review.id, 'Evidence verified independently');
    expect(approved).toMatchObject({ status: 'APPROVED', decidedById: bob.id });
    expect(await summary(student.id)).toMatchObject({ availableMinor: '30000', reservedMinor: '0' });
    expect((await prisma.studentWalletHold.findUniqueOrThrow({ where: { id: holdId } })).status).toBe('RELEASED');
    expect((await prisma.studentWalletOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('RELEASED');
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'FAILED', checkoutKey: null });
    await expect(reviews.approve(carol, review.id, 'Second approval attempt')).rejects.toThrow('REVIEW_APPROVED');
    expect(await prisma.studentWalletJournal.count({ where: { wallet: { userId: student.id }, type: 'RELEASE' } })).toBe(1);
    expect(await prisma.studentWalletAudit.count({ where: { action: { in: ['HOLD_RELEASE_REQUESTED', 'HOLD_RELEASE_APPROVED'] }, data: { path: ['reviewId'], equals: review.id } } })).toBe(2);
    expect((await wallet.reconcile(student.id)).passed).toBe(true);
  });

  it('re-reads evidence at approval: a payment that started moving blocks the release and keeps the request open', async () => {
    const { student, payment, holdId } = await mixedOrder();
    await deactivate(payment.id); closedQuietly();
    const review = await reviews.requestHoldRelease(alice, holdId, 'Looked closed at request time');
    vi.mocked(provider.listLinkPayments).mockResolvedValue([{ id: 'late', status: 'UNDER_REVIEW', amountMinor: 10_000n }]);
    await expect(reviews.approve(bob, review.id, 'Approving after evidence moved')).rejects.toThrow('FINALITY_IN_FLIGHT');
    expect((await prisma.studentWalletReview.findUniqueOrThrow({ where: { id: review.id } })).status).toBe('PENDING');
    expect(await summary(student.id)).toMatchObject({ reservedMinor: '30000' });
  });

  it('two approvers racing: at most one decision executes, never two', async () => {
    const { student, payment, holdId } = await mixedOrder();
    await deactivate(payment.id); closedQuietly();
    const review = await reviews.requestHoldRelease(alice, holdId, 'Race between two approvers');
    const results = await Promise.allSettled([reviews.approve(bob, review.id, 'Approver one'), reviews.approve(carol, review.id, 'Approver two')]);
    expect(results.filter(result => result.status === 'fulfilled').length).toBeLessThanOrEqual(1);
    // Lock contention may defer both; the request then stays open and a retry completes it once.
    if (!results.some(result => result.status === 'fulfilled')) {
      expect(['PENDING', 'EXECUTING']).toContain((await prisma.studentWalletReview.findUniqueOrThrow({ where: { id: review.id } })).status);
      await reviews.approve(bob, review.id, 'Retry after contention');
    }
    expect(await prisma.studentWalletJournal.count({ where: { wallet: { userId: student.id }, type: 'RELEASE' } })).toBe(1);
    expect(await summary(student.id)).toMatchObject({ availableMinor: '30000', reservedMinor: '0' });
  });

  it('an approval racing a late success never both releases and captures, across repeated rounds', async () => {
    const outcomes = new Set<string>();
    for (let round = 0; round < 6; round++) {
      const { student, camp, payment, holdId } = await mixedOrder();
      await deactivate(payment.id); closedQuietly();
      const review = await reviews.requestHoldRelease(alice, holdId, `Race round ${round}`);
      await Promise.allSettled([reviews.approve(bob, review.id, 'Approval during a late webhook'), paidWebhook(payment)]);
      const hold = await prisma.studentWalletHold.findUniqueOrThrow({ where: { id: holdId } });
      const after = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
      const enrolled = (await enrollment(student.id, camp.id))?.status === 'ACTIVE';
      const flagged = Boolean((after.metadata as Record<string, unknown>).walletSettlementReviewAt);
      if (hold.status === 'CAPTURED') {
        // The success won: one purchase, access granted, nothing released.
        expect(after.status).toBe('PAID'); expect(enrolled).toBe(true);
        outcomes.add('captured');
      } else if (hold.status === 'RELEASED') {
        // The release won: the share is back, the late cash is a case, no access, no debit.
        expect(enrolled).toBe(false);
        expect(await prisma.studentWalletJournal.count({ where: { wallet: { userId: student.id }, type: 'CAPTURE' } })).toBe(0);
        outcomes.add(flagged ? 'released+late-case' : 'released (webhook retried later)');
      } else {
        // Both lost the lock race this round: nothing moved, both retry later.
        expect(hold.status).toBe('RESERVED'); expect(enrolled).toBe(false);
        outcomes.add('both deferred');
      }
      expect((await wallet.reconcile(student.id)).passed).toBe(true);
    }
    console.info('approval vs late-success outcomes:', [...outcomes].join(' | '));
    expect(outcomes.size).toBeGreaterThan(0);
  }, 120_000);

  describe('late external payment after a release', () => {
    const releasedThenPaid = async () => {
      const order = await mixedOrder();
      await deactivate(order.payment.id); closedQuietly();
      const review = await reviews.requestHoldRelease(alice, order.holdId, 'Release before a late success');
      await reviews.approve(bob, review.id, 'Released on candidate evidence');
      await paidWebhook(order.payment);
      return order;
    };
    const providerSays = (refundedMinor: bigint | null, status = 'SUCCEEDED') =>
      vi.mocked(provider.inspectPayment).mockResolvedValue({ id: 'late-attempt', status, amountMinor: 10_000n, refundedMinor });

    it('becomes a case: no access, no wallet debit, listed for review', async () => {
      const { student, camp, payment } = await releasedThenPaid();
      expect(await enrollment(student.id, camp.id)).toBeNull();
      expect(await summary(student.id)).toMatchObject({ availableMinor: '30000', reservedMinor: '0' });
      expect((await reviews.listLatePayments()).items.map(item => item.paymentId)).toContain(payment.id);
    });

    it('refunds the source once after an independent finance approval, re-verified at the provider', async () => {
      const { student, payment } = await releasedThenPaid();
      providerSays(0n);
      const review = await reviews.requestLatePaymentRefund(alice, payment.id, 'Paid after its hold was released');
      await expect(reviews.approve(alice, review.id, 'Self approval attempt')).rejects.toThrow('INDEPENDENT_APPROVAL_REQUIRED');
      await reviews.approve(bob, review.id, 'Refund to original card');
      expect(refundAtGateway).toHaveBeenCalledTimes(1);
      expect(refundAtGateway).toHaveBeenCalledWith(expect.objectContaining({ verifiedPaymentId: 'late-attempt', amount: 100 }));
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'REFUNDED', settlementPending: false });
      expect(await summary(student.id)).toMatchObject({ availableMinor: '30000' });
      await expect(reviews.requestLatePaymentRefund(carol, payment.id, 'Second refund request')).rejects.toThrow('NOT_A_LATE_PAYMENT_CASE');
    });

    it('a refund already done at the provider closes the case without a second refund', async () => {
      const { payment } = await releasedThenPaid();
      providerSays(0n);
      const review = await reviews.requestLatePaymentRefund(alice, payment.id, 'Paid after its hold was released');
      providerSays(10_000n, 'REFUNDED');
      const done = await reviews.approve(bob, review.id, 'Refund to original card');
      expect(done.result).toMatchObject({ alreadyRefunded: true });
      expect(refundAtGateway).not.toHaveBeenCalled();
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('REFUNDED');
    });

    it('an ambiguous gateway failure is never retried blindly', async () => {
      const { payment } = await releasedThenPaid();
      providerSays(0n);
      refundAtGateway.mockRejectedValueOnce(new Error('socket hang up'));
      const first = await reviews.requestLatePaymentRefund(alice, payment.id, 'Paid after its hold was released');
      await expect(reviews.approve(bob, first.id, 'Refund to original card')).rejects.toThrow('REFUND_OUTCOME_UNKNOWN');
      expect((await prisma.studentWalletReview.findUniqueOrThrow({ where: { id: first.id } })).status).toBe('REVIEW');
      // Even after two days, zero completed refunds cannot prove the first request failed.
      const latest = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
      const metadata = latest.metadata as Record<string, unknown>;
      await prisma.payment.update({ where: { id: payment.id }, data: { metadata: {
        ...metadata, lateRefund: { ...(metadata.lateRefund as object), requestedAt: new Date(Date.now() - 48 * 3_600_000).toISOString() },
      } as never } });
      const second = await reviews.requestLatePaymentRefund(alice, payment.id, 'Retry after unknown outcome');
      await expect(reviews.approve(carol, second.id, 'Retry approval')).rejects.toThrow('REFUND_OUTCOME_PENDING');
      expect(refundAtGateway).toHaveBeenCalledTimes(1);
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).not.toBe('REFUNDED');
    });

    it('a late-payment refund approval needs the finance refund permission', async () => {
      const { payment } = await releasedThenPaid();
      providerSays(0n);
      const review = await reviews.requestLatePaymentRefund(alice, payment.id, 'Paid after its hold was released');
      const mentor = asActor(await user('STUDENT'));
      await expect(reviews.approve(mentor, review.id, 'No finance permission')).rejects.toThrow('FINANCE_REFUND_REQUIRED');
    });
  });
});
