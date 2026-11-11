import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { User } from '@prisma/client';
import type { AuthUser } from '@etra/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { WalletReviewsService } from '../src/modules/payments/wallet-reviews.service';
import { StudentWalletService } from '../src/modules/student-wallet/student-wallet.service';
import { PAYMENT_PROVIDER, type IPaymentProvider, type VerifiedWebhook } from '../src/modules/payments/providers/payment-provider.interface';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema } from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('wallet review finalization recovery after financial commit (database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let payments: PaymentsService;
  let wallet: StudentWalletService;
  let reviews: WalletReviewsService;
  let provider: Required<IPaymentProvider>;
  let requester: AuthUser;
  let approver: AuthUser;
  let recoveryOperator: AuthUser;

  const user = (role: 'STUDENT' | 'ADMIN' = 'STUDENT') => prisma.user.create({ data: {
    email: `${randomUUID()}@review-audit.test`, fullName: 'Review finalization fixture', role, status: 'ACTIVE',
  } });
  const actor = (row: User): AuthUser => ({ id: row.id, email: row.email, role: row.role }) as AuthUser;
  const flag = (name: string) => prisma.setting.upsert({ where: { key: `studentWallet.${name}` },
    create: { key: `studentWallet.${name}`, value: true, group: 'studentWallet' }, update: { value: true } });
  const order = async () => {
    const student = await user();
    const course = await prisma.course.create({ data: { title: 'Review finalization camp', slug: randomUUID(),
      price: 400, isFree: false, status: 'PUBLISHED', deliveryMode: 'RECORDED' } });
    const [grantRequester, grantApprover] = await Promise.all([user('ADMIN'), user('ADMIN')]);
    const adjustment = await wallet.requestAdjustment(grantRequester.id, randomUUID(), {
      userId: student.id, amountMinor: '30000', direction: 'CREDIT', category: 'PROMOTIONAL', kind: 'GIFT',
      reason: 'Review audit funding fixture', reference: randomUUID(),
    });
    await wallet.approveAdjustment(grantApprover.id, adjustment.id);
    const { payment } = await payments.createCoursePayment(student.id, {
      courseId: course.id, useWallet: true, expectedTotalMinor: '40000',
    }, undefined, `audit-${randomUUID()}`);
    const saved = await prisma.studentWalletOrder.findUniqueOrThrow({ where: { paymentId: payment.id } });
    const hold = await wallet.reserve({ userId: student.id, amountMinor: saved.walletMinor,
      sourceId: saved.id, businessKey: `order:${saved.id}:reserve` });
    await prisma.studentWalletOrder.update({ where: { id: saved.id }, data: { holdId: hold.holdId, status: 'RESERVED' } });
    await prisma.payment.update({ where: { id: payment.id }, data: { linkDeactivatedAt: new Date(Date.now() - 30 * 3_600_000) } });
    return { student, course, payment, holdId: hold.holdId!, orderId: saved.id };
  };

  const failApprovalAudit = async () => {
    await prisma.$executeRawUnsafe(`CREATE FUNCTION audit_fixture_fail_approval() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.action IN ('HOLD_RELEASE_APPROVED','LATE_PAYMENT_REFUND_APPROVED') THEN
        RAISE EXCEPTION 'fixture approval audit storage unavailable'; END IF; RETURN NEW; END $$`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER audit_fixture_fail_approval BEFORE INSERT ON student_wallet_audit
      FOR EACH ROW EXECUTE FUNCTION audit_fixture_fail_approval()`);
  };
  const restoreAudit = async () => {
    await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS audit_fixture_fail_approval ON student_wallet_audit');
    await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS audit_fixture_fail_approval()');
  };

  beforeAll(async () => {
    applyTestEnv(); resetTestSchema();
    ({ app, prisma } = await createTestApp());
    payments = app.get(PaymentsService); wallet = app.get(StudentWalletService); reviews = app.get(WalletReviewsService);
    provider = app.get(PAYMENT_PROVIDER);
    vi.spyOn(provider, 'createPayment').mockImplementation(async () => ({ providerPaymentId: randomUUID(), paymentUrl: 'https://provider.test/review-audit' }));
    vi.spyOn(provider, 'inspectPaymentLink').mockResolvedValue({ status: 'INACTIVE', validUntil: null, amountCollected: 0 });
    vi.spyOn(provider, 'listLinkPayments').mockResolvedValue([{ id: 'failed-attempt', status: 'FAILED', amountMinor: 10_000n }]);
    vi.spyOn(provider, 'inspectPayment').mockResolvedValue({ id: 'late-attempt', status: 'SUCCEEDED', amountMinor: 10_000n, refundedMinor: 0n });
    vi.spyOn(provider, 'refund').mockResolvedValue({});
    vi.spyOn(provider, 'verifyWebhook');
    [requester, approver, recoveryOperator] = (await Promise.all([user('ADMIN'), user('ADMIN'), user('ADMIN')])).map(actor) as [AuthUser, AuthUser, AuthUser];
  }, 180_000);

  beforeEach(async () => {
    for (const name of ['visible', 'creditsEnabled', 'spendEnabled', 'mixedSpendEnabled', 'providerFinalityVerified', 'holdReleaseEnabled', 'latePaymentRefundEnabled']) await flag(name);
    vi.mocked(provider.refund).mockClear();
  });

  afterAll(async () => { if (prisma) await restoreAudit(); vi.restoreAllMocks(); await app?.close(); });

  it('keeps a financially released hold resumable when approval audit fails, then finalizes once', async () => {
    const fixture = await order();
    const review = await reviews.requestHoldRelease(requester, fixture.holdId, 'Fresh candidate evidence reviewed');
    await failApprovalAudit();
    try {
      await expect(reviews.approve(approver, review.id, 'Independent release approval')).rejects.toThrow();
      expect((await prisma.studentWalletHold.findUniqueOrThrow({ where: { id: fixture.holdId } })).status).toBe('RELEASED');
      expect((await prisma.studentWalletReview.findUniqueOrThrow({ where: { id: review.id } })).status).toBe('EXECUTING');
    } finally { await restoreAudit(); }
    await prisma.setting.update({ where: { key: 'studentWallet.holdReleaseEnabled' }, data: { value: false } });
    const resumed = await reviews.approve(recoveryOperator, review.id, 'Recover persisted original approval');
    expect(resumed).toMatchObject({ status: 'APPROVED', decidedById: approver.id, decisionNote: 'Independent release approval' });
    expect(await prisma.studentWalletJournal.count({ where: { businessKey: `review:${review.id}:release` } })).toBe(1);
    expect(await prisma.studentWalletAudit.count({ where: { action: 'HOLD_RELEASE_APPROVED', data: { path: ['reviewId'], equals: review.id } } })).toBe(1);
    expect(await wallet.getSummary(fixture.student.id, true)).toMatchObject({ availableMinor: '30000', reservedMinor: '0' });
  });

  it('recovers a crashed EXECUTING release from its durable operation identity', async () => {
    const fixture = await order();
    const review = await reviews.requestHoldRelease(requester, fixture.holdId, 'Release before simulated process loss');
    await prisma.studentWalletReview.update({ where: { id: review.id }, data: { status: 'EXECUTING', decidedById: approver.id,
      decidedAt: new Date(), decisionNote: 'Original independent decision' } });
    await payments.executeWalletHoldRelease(fixture.holdId, review.id);
    // The process died after the financial commit, before recording APPROVED.
    const resumed = await reviews.approve(recoveryOperator, review.id, 'Finalize after process restart');
    expect(resumed).toMatchObject({ status: 'APPROVED', decidedById: approver.id });
    expect(await prisma.studentWalletJournal.count({ where: { businessKey: `review:${review.id}:release` } })).toBe(1);
  });

  it('does not repeat an external refund when its approval bookkeeping fails', async () => {
    const fixture = await order();
    const release = await reviews.requestHoldRelease(requester, fixture.holdId, 'Release before the late cash arrives');
    await reviews.approve(approver, release.id, 'Release verified');
    vi.mocked(provider.verifyWebhook).mockResolvedValueOnce({ providerPaymentId: 'late-attempt', verifiedPaymentId: 'late-attempt',
      providerLinkId: fixture.payment.moyasarPaymentId!, metadata: { paymentId: fixture.payment.id }, amount: 100, currency: 'SAR', status: 'paid' } as VerifiedWebhook);
    await payments.handleWebhook('audit-fixture');
    const review = await reviews.requestLatePaymentRefund(requester, fixture.payment.id, 'Refund late cash to original source');
    await failApprovalAudit();
    try {
      await expect(reviews.approve(approver, review.id, 'Independent refund approval')).rejects.toThrow();
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: fixture.payment.id } })).status).toBe('REFUNDED');
      expect((await prisma.studentWalletReview.findUniqueOrThrow({ where: { id: review.id } })).status).toBe('EXECUTING');
    } finally { await restoreAudit(); }
    const resumed = await reviews.approve(recoveryOperator, review.id, 'Restore approval audit only');
    expect(resumed).toMatchObject({ status: 'APPROVED', decidedById: approver.id });
    expect(provider.refund).toHaveBeenCalledTimes(1);
    expect(await prisma.studentWalletAudit.count({ where: { action: 'LATE_PAYMENT_REFUND_APPROVED', data: { path: ['reviewId'], equals: review.id } } })).toBe(1);
  });

  it('resumes the same uncertain refund decision using provider confirmation without sending money again', async () => {
    const fixture = await order();
    const release = await reviews.requestHoldRelease(requester, fixture.holdId, 'Release before uncertain late refund');
    await reviews.approve(approver, release.id, 'Release verified');
    vi.mocked(provider.verifyWebhook).mockResolvedValueOnce({ providerPaymentId: 'late-attempt', verifiedPaymentId: 'late-attempt',
      providerLinkId: fixture.payment.moyasarPaymentId!, metadata: { paymentId: fixture.payment.id }, amount: 100, currency: 'SAR', status: 'paid' } as VerifiedWebhook);
    await payments.handleWebhook('audit-fixture');
    const review = await reviews.requestLatePaymentRefund(requester, fixture.payment.id, 'Reconcile original refund intent');
    vi.mocked(provider.refund).mockRejectedValueOnce(new Error('accepted remotely, response lost'));
    await expect(reviews.approve(approver, review.id, 'Original refund decision')).rejects.toThrow('REFUND_OUTCOME_UNKNOWN');
    expect((await prisma.studentWalletReview.findUniqueOrThrow({ where: { id: review.id } })).status).toBe('REVIEW');
    vi.mocked(provider.inspectPayment).mockResolvedValueOnce({ id: 'late-attempt', status: 'REFUNDED', amountMinor: 10_000n, refundedMinor: 10_000n });
    const resumed = await reviews.approve(recoveryOperator, review.id, 'Provider now confirms the original refund');
    expect(resumed).toMatchObject({ status: 'APPROVED', decidedById: approver.id, decisionNote: 'Original refund decision' });
    expect(provider.refund).toHaveBeenCalledTimes(1);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: fixture.payment.id } })).status).toBe('REFUNDED');
  });
});
