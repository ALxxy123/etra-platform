import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import type { Payment } from '@prisma/client';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { AccessGrantsService } from '../src/modules/access-grants/access-grants.service';
import { BootcampRosterService } from '../src/modules/courses/bootcamp-roster.service';
import { lockCourseAccess } from '../src/modules/enrollments/course-access-lock';
import { EnrollmentsService } from '../src/modules/enrollments/enrollments.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import {
  PAYMENT_PROVIDER,
  type IPaymentProvider,
  type VerifiedWebhook,
} from '../src/modules/payments/providers/payment-provider.interface';
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
} from './e2e-setup';

/**
 * F-03 — a refund revokes only what THAT payment funded. On a real database:
 * the course-access advisory lock, settlement and refund retries all run for
 * real; only the payment provider's network calls are stubbed.
 *
 * Invariant under test: whenever a non-refunded PAID purchase (or an active
 * grant) exists for a student and course, the enrollment is ACTIVE.
 */
const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('payment-aware entitlement revocation — F-03 (database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let payments: PaymentsService;
  let grants: AccessGrantsService;
  let roster: BootcampRosterService;
  let provider: IPaymentProvider;
  let refundAtGateway: MockInstance<IPaymentProvider['refund']>;
  let adminId = '';

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    payments = app.get(PaymentsService);
    grants = app.get(AccessGrantsService);
    roster = app.get(BootcampRosterService);
    provider = app.get(PAYMENT_PROVIDER);
    vi.spyOn(provider, 'createPayment').mockImplementation(async () => {
      const id = randomUUID();
      return { providerPaymentId: id, paymentUrl: `https://provider.test/${id}` };
    });
    refundAtGateway = vi.spyOn(provider, 'refund').mockResolvedValue({});
    vi.spyOn(provider, 'verifyWebhook').mockRejectedValue(new Error('set per test'));
    adminId = (
      await prisma.user.create({
        data: { email: `${randomUUID()}@etra.test`, fullName: 'Admin', role: 'ADMIN', status: 'ACTIVE' },
      })
    ).id;
  }, 180_000);

  beforeEach(() => {
    refundAtGateway.mockClear();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  const student = () =>
    prisma.user.create({
      data: { email: `${randomUUID()}@etra.test`, fullName: 'Student', status: 'ACTIVE' },
    });
  const course = () =>
    prisma.course.create({
      data: {
        title: 'Refund camp',
        slug: `refund-${randomUUID()}`,
        price: 200,
        isFree: false,
        status: 'PUBLISHED',
        deliveryMode: 'RECORDED',
      },
    });
  /** A pending online purchase, as a checkout leaves it before settlement. */
  const pending = (userId: string, courseId: string, provider: 'STREAMPAY' | 'OFFLINE' = 'STREAMPAY') =>
    prisma.payment.create({
      data: {
        userId,
        courseId,
        type: 'ONE_TIME',
        status: 'PENDING',
        provider,
        amount: 200,
        moyasarPaymentId: provider === 'STREAMPAY' ? `link-${randomUUID()}` : null,
        offlineReference: provider === 'OFFLINE' ? `TRF-${randomUUID()}` : null,
      },
    });
  const purchase = async (userId: string, courseId: string, via: 'STREAMPAY' | 'OFFLINE' = 'STREAMPAY') =>
    payments.settlePayment(await pending(userId, courseId, via), true);
  const refundWebhook = async (payment: Payment) => {
    vi.mocked(provider.verifyWebhook).mockResolvedValueOnce({
      providerPaymentId: randomUUID(),
      providerLinkId: payment.moyasarPaymentId ?? undefined,
      metadata: { paymentId: payment.id },
      amount: Number(payment.amount),
      currency: 'SAR',
      status: 'refunded',
    } as VerifiedWebhook);
    await payments.handleWebhook('e2e');
  };
  const refundByAdmin = (payment: Payment) =>
    payments.refundByAdmin(payment.id, { reason: 'REQUESTED_BY_CUSTOMER' }, adminId);
  const enrollment = (studentId: string, courseId: string) =>
    prisma.enrollment.findUniqueOrThrow({
      where: { studentId_courseId: { studentId, courseId } },
    });
  const reload = (id: string) => prisma.payment.findUniqueOrThrow({ where: { id } });

  it('refunding one of two paid purchases keeps access; refunding the last one revokes it', async () => {
    const [s, c] = await Promise.all([student(), course()]);
    const first = await purchase(s.id, c.id);
    const duplicate = await purchase(s.id, c.id);
    expect((await enrollment(s.id, c.id)).status).toBe('ACTIVE');

    await refundByAdmin(duplicate);
    expect(refundAtGateway).toHaveBeenCalledTimes(1);
    expect((await enrollment(s.id, c.id)).status).toBe('ACTIVE');
    const refunded = await reload(duplicate.id);
    expect(refunded.status).toBe('REFUNDED');
    expect(refunded.metadata).toMatchObject({ accessRetainedBy: 'payment', accessRetainedById: first.id });
    const notice = await prisma.notification.findFirstOrThrow({
      where: { userId: s.id, dedupeKey: `payment:${duplicate.id}:refunded` },
    });
    expect(notice.message).toContain('باقٍ');

    await refundByAdmin(first);
    expect((await enrollment(s.id, c.id)).status).toBe('CANCELLED');
  });

  it('refunding the online payment of a student who also paid by bank transfer keeps access (one of several sources)', async () => {
    const [s, c] = await Promise.all([student(), course()]);
    const online = await purchase(s.id, c.id);
    const transfer = await purchase(s.id, c.id, 'OFFLINE');
    await refundWebhook(online);
    expect((await enrollment(s.id, c.id)).status).toBe('ACTIVE');
    expect((await reload(online.id)).metadata).toMatchObject({ accessRetainedById: transfer.id });
  });

  it('a delayed refund retry after a repurchase does not revoke the new purchase', async () => {
    const [s, c] = await Promise.all([student(), course()]);
    const original = await purchase(s.id, c.id);
    // The refund cancels access, but its session sync fails: the step is retried later.
    vi.spyOn(roster, 'removeStudentFromCourseSessions').mockRejectedValueOnce(new Error('roster unavailable'));
    await refundWebhook(original);
    const unfinished = await reload(original.id);
    expect([unfinished.status, unfinished.settlementPending, unfinished.accessRevokedAt]).toEqual(['REFUNDED', true, null]);
    expect((await enrollment(s.id, c.id)).status).toBe('CANCELLED');

    // The student buys again before the retry runs.
    await purchase(s.id, c.id);
    expect((await enrollment(s.id, c.id)).status).toBe('ACTIVE');

    await prisma.payment.update({ where: { id: original.id }, data: { settlementRetryAt: new Date(0) } });
    await payments.retryPendingSettlements();
    const finished = await reload(original.id);
    expect(finished.settlementPending).toBe(false);
    expect(finished.accessRevokedAt).not.toBeNull();
    expect((await enrollment(s.id, c.id)).status).toBe('ACTIVE');
  });

  it('a redelivered refund event after a repurchase leaves the repurchased access intact', async () => {
    const [s, c] = await Promise.all([student(), course()]);
    const original = await purchase(s.id, c.id);
    await refundWebhook(original);
    expect((await enrollment(s.id, c.id)).status).toBe('CANCELLED');
    const repurchase = await purchase(s.id, c.id);
    await refundWebhook(original);
    await refundWebhook(original);
    expect((await enrollment(s.id, c.id)).status).toBe('ACTIVE');
    expect((await reload(repurchase.id)).status).toBe('PAID');
  });

  it('an active complimentary seat survives a late retry of an older refund', async () => {
    const [s, c] = await Promise.all([student(), course()]);
    const original = await purchase(s.id, c.id);
    await refundWebhook(original);
    await grants.grant({ studentId: s.id, courseId: c.id, reason: 'scholarship' }, adminId);
    expect((await enrollment(s.id, c.id)).status).toBe('ACTIVE');

    // Simulate an unfinished earlier attempt of that refund being retried now.
    await prisma.payment.update({
      where: { id: original.id },
      data: { settlementPending: true, settlementRetryAt: new Date(0), accessRevokedAt: null },
    });
    await payments.retryPendingSettlements();
    expect((await enrollment(s.id, c.id)).status).toBe('ACTIVE');
    expect((await reload(original.id)).metadata).toMatchObject({ accessRetainedBy: 'grant' });
  });

  it('checkout, grant, late settlement, then refund preserves the independent grant', async () => {
    const [s, c] = await Promise.all([student(), course()]);
    const { payment: checkout } = await payments.createCoursePayment(s.id, { courseId: c.id });
    const grant = await grants.grant({ studentId: s.id, courseId: c.id, reason: 'scholarship' }, adminId);
    const before = await enrollment(s.id, c.id);
    expect(before.activeGrantId).toBe(grant.id);

    const paid = await payments.settlePayment(checkout, true);
    const settled = await enrollment(s.id, c.id);
    expect(settled.activeGrantId).toBe(grant.id);
    expect(settled.expiresAt).toEqual(before.expiresAt);
    expect(settled.accessStartsAt).toEqual(before.accessStartsAt);

    await refundByAdmin(paid);
    const retained = await enrollment(s.id, c.id);
    expect([retained.status, retained.activeGrantId]).toEqual(['ACTIVE', grant.id]);
    expect((await reload(paid.id)).metadata).toMatchObject({
      accessRetainedBy: 'grant', accessRetainedById: grant.id,
    });
    expect((await prisma.accessGrant.findUniqueOrThrow({ where: { id: grant.id } })).revokedAt).toBeNull();

    // Once the grant is also revoked, no legitimate funding source remains.
    await grants.revoke(grant.id, adminId);
    expect((await enrollment(s.id, c.id)).status).toBe('CANCELLED');
  });

  it('revoking the grant after late settlement keeps paid access until that payment is refunded', async () => {
    const [s, c] = await Promise.all([student(), course()]);
    const { payment: checkout } = await payments.createCoursePayment(s.id, { courseId: c.id });
    const grant = await grants.grant({ studentId: s.id, courseId: c.id, reason: 'scholarship' }, adminId);
    const paid = await payments.settlePayment(checkout, true);

    await grants.revoke(grant.id, adminId);
    const retained = await enrollment(s.id, c.id);
    expect([retained.status, retained.activeGrantId]).toEqual(['ACTIVE', null]);
    expect((await reload(paid.id)).status).toBe('PAID');

    await refundByAdmin(paid);
    expect((await enrollment(s.id, c.id)).status).toBe('CANCELLED');
  });

  it('concurrent settlement of a new purchase and refund of the old one never leaves a paid student without access', async () => {
    for (let round = 0; round < 8; round += 1) {
      const [s, c] = await Promise.all([student(), course()]);
      const old = await purchase(s.id, c.id);
      const fresh = await pending(s.id, c.id);
      await Promise.all([payments.settlePayment(fresh, true), refundWebhook(old)]);

      const [oldNow, freshNow, access] = await Promise.all([
        reload(old.id),
        reload(fresh.id),
        enrollment(s.id, c.id),
      ]);
      expect([oldNow.status, freshNow.status], `round ${round}`).toEqual(['REFUNDED', 'PAID']);
      expect(access.status, `round ${round}`).toBe('ACTIVE');
    }
  });

  it('settlement and refund revocation both wait on the same course-access lock (deterministic)', async () => {
    const enrollments = app.get(EnrollmentsService);
    const [s, c] = await Promise.all([student(), course()]);
    const old = await purchase(s.id, c.id);
    await prisma.payment.update({ where: { id: old.id }, data: { status: 'REFUNDED' } });

    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let held!: () => void;
    const lockHeld = new Promise<void>((resolve) => (held = resolve));
    const holder = prisma.$transaction(
      async (tx) => {
        await lockCourseAccess(tx, s.id, c.id);
        held();
        await released;
      },
      { timeout: 30_000 },
    );
    await lockHeld;

    const order: string[] = [];
    const revoke = enrollments
      .revokeAfterRefund(s.id, c.id, old.id)
      .then((outcome) => order.push(`revoke:${outcome.revoked}`));
    const enroll = enrollments.enrollAfterPayment(s.id, c.id).then(() => order.push('enroll'));
    await new Promise((resolve) => setTimeout(resolve, 500));
    // Neither path may read or write the enrollment while the lock is held.
    expect(order).toEqual([]);
    expect((await enrollment(s.id, c.id)).status).toBe('ACTIVE');

    release();
    await Promise.all([holder, revoke, enroll]);
    expect(order).toHaveLength(2);
  });

  it('concurrent refunds of both purchases revoke access exactly once and leave it revoked', async () => {
    for (let round = 0; round < 6; round += 1) {
      const [s, c] = await Promise.all([student(), course()]);
      const a = await purchase(s.id, c.id);
      const b = await purchase(s.id, c.id);
      await Promise.all([refundByAdmin(a), refundByAdmin(b)]);
      const [aNow, bNow, access] = await Promise.all([reload(a.id), reload(b.id), enrollment(s.id, c.id)]);
      expect([aNow.status, bNow.status], `round ${round}`).toEqual(['REFUNDED', 'REFUNDED']);
      expect(access.status, `round ${round}`).toBe('CANCELLED');
    }
  });

  it('an admin disciplinary revocation is not undone by the payment-aware refund rule', async () => {
    const [s, c] = await Promise.all([student(), course()]);
    const a = await purchase(s.id, c.id);
    await purchase(s.id, c.id);
    // Admin revokes access directly (not a refund): a policy decision that stands.
    await prisma.enrollment.updateMany({
      where: { studentId: s.id, courseId: c.id },
      data: { status: 'CANCELLED' },
    });
    await refundByAdmin(a);
    expect((await enrollment(s.id, c.id)).status).toBe('CANCELLED');
  });
});
