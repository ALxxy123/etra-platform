import { randomUUID } from 'node:crypto';
import { ConflictException, type INestApplication } from '@nestjs/common';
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
import {
  CouponsService,
  OPEN_CHECKOUT_HOLD_MESSAGE,
} from '../src/modules/coupons/coupons.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { CheckoutSessionsService } from '../src/modules/payments/checkout-sessions.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { ManualPaymentsService } from '../src/modules/payments/manual-payments.service';
import { EnrollmentsService } from '../src/modules/enrollments/enrollments.service';
import { AccessGrantsService } from '../src/modules/access-grants/access-grants.service';
import {
  GatewayRequestRejectedError,
  GatewayUnavailableError,
} from '../src/modules/payments/providers/gateway-errors';
import {
  PAYMENT_PROVIDER,
  type IPaymentProvider,
  type PaymentLinkState,
  type VerifiedWebhook,
} from '../src/modules/payments/providers/payment-provider.interface';
import { SettingsService } from '../src/modules/settings/settings.service';
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
} from './e2e-setup';

/**
 * Checkout lifecycle (F-01 / P-01) on a real PostgreSQL: advisory locks, the
 * unique open-checkout key, the link-lifecycle job and settlement all run for
 * real. Only the payment provider's network calls are stubbed.
 *
 * Defaults under test: link TTL 60 min, grace 24 h, mode `dry-run` (no link
 * is ever modified; links created by 1.40.0 are released only after a
 * read-only confirmation). `live` is enabled explicitly where tested.
 */
const describeE2E = hasTestDatabase ? describe : describe.skip;

const MIN = 60_000;
const HOUR = 60 * MIN;
const TTL = 60 * MIN;
const GRACE = 24 * HOUR;
const CLOSED: PaymentLinkState = { status: 'INACTIVE', validUntil: null, amountCollected: 0 };

describeE2E('checkout lifecycle (database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let payments: PaymentsService;
  let coupons: CouponsService;
  let checkouts: CheckoutSessionsService;
  let settings: SettingsService;
  let provider: IPaymentProvider;
  let createLink: MockInstance<IPaymentProvider['createPayment']>;
  let deactivate: MockInstance<NonNullable<IPaymentProvider['deactivatePaymentLink']>>;
  let inspect: MockInstance<NonNullable<IPaymentProvider['inspectPaymentLink']>>;
  let notifyAdmins: MockInstance<NotificationsService['notifyAdmins']>;

  /**
   * Financial settings (group `finance`) need an identified operator holding
   * FINANCE_SETTINGS_MANAGE and are audited (1.97.0); the suite acts as an admin.
   */
  let operatorId = '';
  const configure = (input: Record<string, unknown>) =>
    settings.update(input as never, operatorId, { role: 'ADMIN' });
  const setMode = (mode: 'off' | 'dry-run' | 'live') =>
    configure({ 'payments.checkout.linkDeactivationMode': mode });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    operatorId = (await prisma.user.create({ data: {
      email: `${randomUUID()}@operator.test`, fullName: 'Checkout operator', role: 'ADMIN', status: 'ACTIVE',
    } })).id;
    payments = app.get(PaymentsService);
    coupons = app.get(CouponsService);
    checkouts = app.get(CheckoutSessionsService);
    settings = app.get(SettingsService);
    provider = app.get(PAYMENT_PROVIDER);
    createLink = vi.spyOn(provider, 'createPayment');
    deactivate = vi.spyOn(provider as Required<IPaymentProvider>, 'deactivatePaymentLink');
    inspect = vi.spyOn(provider as Required<IPaymentProvider>, 'inspectPaymentLink');
    vi.spyOn(provider, 'verifyWebhook').mockRejectedValue(new Error('set per test'));
    notifyAdmins = vi.spyOn(app.get(NotificationsService), 'notifyAdmins');
  }, 180_000);

  beforeEach(async () => {
    // Every test starts with no leftover open checkouts or reservations…
    deactivate.mockReset().mockResolvedValue(CLOSED);
    inspect.mockReset().mockResolvedValue(CLOSED);
    await setMode('live');
    await payments.expireStaleCheckouts(new Date(Date.now() + 365 * 24 * HOUR));
    await prisma.setting.deleteMany({ where: { key: 'internal.checkout.providerAuthPauseUntil' } });
    await setMode('dry-run');
    // …and with clean call records.
    createLink.mockReset().mockImplementation(async () => {
      const id = randomUUID();
      return { providerPaymentId: id, paymentUrl: `https://provider.test/${id}` };
    });
    deactivate.mockReset().mockResolvedValue(CLOSED);
    inspect.mockReset().mockResolvedValue(CLOSED);
    notifyAdmins.mockClear();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  const buyer = () =>
    prisma.user.create({
      data: { email: `${randomUUID()}@etra.test`, fullName: 'Buyer', status: 'ACTIVE' },
    });
  const course = (price = 100) =>
    prisma.course.create({
      data: {
        title: 'Lifecycle',
        slug: `lifecycle-${randomUUID()}`,
        price,
        isFree: false,
        status: 'PUBLISHED',
        deliveryMode: 'RECORDED',
      },
    });
  const coupon = (limits: { maxPerUser?: number; maxRedemptions?: number } = {}) =>
    prisma.coupon.create({
      data: {
        code: `L${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`,
        type: 'FIXED',
        value: 10,
        courseIds: [],
        ...limits,
      },
    });
  const legacyLink = (userId: string, courseId: string, couponId?: string, ageMs = 30 * 24 * HOUR) =>
    prisma.payment.create({
      data: {
        userId, type: 'ONE_TIME', status: 'PENDING', provider: 'STREAMPAY',
        amount: couponId ? 90 : 100, courseId, couponId, discountAmount: couponId ? 10 : null,
        moyasarPaymentId: `legacy-${randomUUID()}`, createdAt: at(-ageMs),
      },
    });
  const checkout = (userId: string, courseId: string, couponCode?: string) =>
    payments.createCoursePayment(userId, { courseId, couponCode } as never);
  const reload = (id: string) => prisma.payment.findUniqueOrThrow({ where: { id } });
  const audits = (paymentId: string) =>
    prisma.paymentLinkAudit.findMany({ where: { paymentId }, orderBy: { createdAt: 'asc' } });
  const webhook = async (payment: Payment, status: 'paid' | 'failed', amount: number) => {
    vi.mocked(provider.verifyWebhook).mockResolvedValueOnce({
      providerPaymentId: randomUUID(),
      providerLinkId: payment.moyasarPaymentId ?? undefined,
      metadata: { paymentId: payment.id },
      amount,
      currency: 'SAR',
      status,
    } as VerifiedWebhook);
    await payments.handleWebhook('e2e');
  };
  const at = (offsetMs: number) => new Date(Date.now() + offsetMs);
  const ctx = (courseId: string) => ({ kind: 'course' as const, courseId, amount: 100 });
  const slotFreeFor = async (code: string, courseId: string) =>
    coupons.resolveForPurchase(code, (await buyer()).id, ctx(courseId)).then(() => true, () => false);

  // ───────────────────────── idempotency and concurrency ─────────────────────────

  it('duplicate submission returns the same link instead of opening a second payable one', async () => {
    const [user, c] = await Promise.all([buyer(), course()]);
    const first = await checkout(user.id, c.id);
    const second = await checkout(user.id, c.id);

    expect(second.paymentUrl).toBe(first.paymentUrl);
    expect(second.payment.id).toBe(first.payment.id);
    expect(createLink).toHaveBeenCalledTimes(1);
    expect(await prisma.payment.count({ where: { userId: user.id, courseId: c.id } })).toBe(1);
    // The provider receives the expiry it must enforce (`valid_until`).
    const expiresAt = createLink.mock.calls[0]![0].expiresAt!;
    expect(Math.abs(expiresAt.getTime() - (Date.now() + TTL))).toBeLessThan(MIN);
    expect((await reload(first.payment.id)).checkoutExpiresAt).toEqual(expiresAt);
  });

  it('concurrent checkout creation opens exactly one link; the rest reuse it or are told it is in progress', async () => {
    const [user, c] = await Promise.all([buyer(), course()]);
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => checkout(user.id, c.id)),
    );
    const fulfilled = results.filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof checkout>>> =>
        r.status === 'fulfilled',
    );
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');

    expect(createLink).toHaveBeenCalledTimes(1);
    expect(await prisma.payment.count({ where: { userId: user.id, courseId: c.id } })).toBe(1);
    expect(new Set(fulfilled.map((r) => r.value.paymentUrl)).size).toBe(1);
    for (const r of rejected) expect(r.reason).toBeInstanceOf(ConflictException);
  });

  it.each(['manual', 'grant'] as const)(
    'a %s committed after checkout preflight prevents a new payable checkout under the shared lock',
    async (source) => {
      const [user, actor, c, limited] = await Promise.all([
        buyer(), buyer(), course(), coupon({ maxRedemptions: 1 }),
      ]);
      const enrollments = app.get(EnrollmentsService);
      const originalPreflight = enrollments.hasLiveEnrollment.bind(enrollments);
      let announcePreflight!: () => void;
      let resumeCheckout!: () => void;
      const reachedPreflight = new Promise<void>((resolve) => { announcePreflight = resolve; });
      const resume = new Promise<void>((resolve) => { resumeCheckout = resolve; });
      const preflight = vi.spyOn(enrollments, 'hasLiveEnrollment').mockImplementationOnce(
        async (studentId, courseId) => {
          const result = await originalPreflight(studentId, courseId);
          announcePreflight();
          await resume;
          return result;
        },
      );
      // Attach rejection handling before the deliberate interleaving.
      const pendingCheckout = checkout(user.id, c.id, limited.code)
        .then(() => null, (error: unknown) => error);
      let settlement: MockInstance<PaymentsService['settlePayment']> | undefined;
      try {
        await reachedPreflight;
        if (source === 'manual') {
          // Simulate durable PAID committed while enrollment synchronization
          // remains pending: the paid-payment guard must work independently.
          settlement = vi.spyOn(payments, 'settlePayment').mockRejectedValueOnce(
            new Error('defer enrollment synchronization'),
          );
          const recorded = await app.get(ManualPaymentsService).record({
            studentId: user.id,
            courseId: c.id,
            amount: 100,
            reference: `manual-race-${randomUUID()}`,
            transferredAt: new Date(),
          }, actor.id);
          expect(recorded.status).toBe('PAID');
          expect(await prisma.enrollment.count({ where: { studentId: user.id, courseId: c.id } })).toBe(0);
        } else {
          await app.get(AccessGrantsService).grant({
            studentId: user.id, courseId: c.id, reason: 'checkout-race-scholarship',
          }, actor.id);
          expect(await prisma.payment.count({ where: { userId: user.id, courseId: c.id } })).toBe(0);
        }
        resumeCheckout();
        expect(await pendingCheckout).toBeInstanceOf(ConflictException);
        expect(createLink).not.toHaveBeenCalled();
        expect(await prisma.payment.count({
          where: { userId: user.id, courseId: c.id, status: 'PENDING' },
        })).toBe(0);
        expect(await slotFreeFor(limited.code, c.id)).toBe(true);
      } finally {
        resumeCheckout();
        await pendingCheckout;
        settlement?.mockRestore();
        preflight.mockRestore();
      }
    },
  );

  it('a paid purchase still blocks another checkout when its enrollment is administratively cancelled', async () => {
    const [user, c] = await Promise.all([buyer(), course()]);
    await prisma.payment.create({
      data: { userId: user.id, courseId: c.id, type: 'ONE_TIME', status: 'PAID', provider: 'OFFLINE', amount: 100 },
    });
    await prisma.enrollment.create({
      data: { studentId: user.id, courseId: c.id, status: 'CANCELLED' },
    });
    await expect(checkout(user.id, c.id)).rejects.toBeInstanceOf(ConflictException);
    expect(createLink).not.toHaveBeenCalled();
    expect(await prisma.payment.count({ where: { userId: user.id, courseId: c.id } })).toBe(1);
  });

  it('the database itself refuses a second open checkout for the same buyer and course', async () => {
    const [user, c] = await Promise.all([buyer(), course()]);
    const row = {
      userId: user.id,
      type: 'ONE_TIME' as const,
      provider: 'STREAMPAY' as const,
      amount: 100,
      courseId: c.id,
      checkoutKey: `course:${user.id}:${c.id}`,
    };
    await prisma.payment.create({ data: row });
    await expect(prisma.payment.create({ data: row })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('a failure inside the checkout transaction leaves no row, no open key and no coupon hold', async () => {
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    await expect(
      checkouts.openCourseCheckout({
        userId: user.id,
        courseId: c.id,
        provider: 'STREAMPAY',
        reusable: true,
        couponCode: limited.code,
        context: ctx(c.id),
        now: new Date(),
        expiresAt: at(TTL),
        expectedTotal: (d) => 100 - d,
        create: async (tx, applied, lifecycle) => {
          await tx.payment.create({
            data: {
              userId: user.id, type: 'ONE_TIME', provider: 'STREAMPAY', amount: 90,
              courseId: c.id, couponId: applied!.coupon.id, ...lifecycle,
            },
          });
          throw new Error('database write failed mid-transaction');
        },
      }),
    ).rejects.toThrow('mid-transaction');
    expect(await prisma.payment.count({ where: { userId: user.id } })).toBe(0);
    expect(await slotFreeFor(limited.code, c.id)).toBe(true);
    await expect(checkout(user.id, c.id, limited.code)).resolves.toBeTruthy();
  });

  // ─────────────────────────── superseding (P-01) ───────────────────────────

  it('a price rise supersedes the open link and issues a new one at today’s price (dry-run: the old link is not modified)', async () => {
    const [user, c] = await Promise.all([buyer(), course(100)]);
    const old = await checkout(user.id, c.id);
    await prisma.course.update({ where: { id: c.id }, data: { price: 500 } });
    const fresh = await checkout(user.id, c.id);

    expect(fresh.paymentUrl).not.toBe(old.paymentUrl);
    expect(Number(fresh.payment.amount)).toBe(500);
    const superseded = await reload(old.payment.id);
    expect(superseded.checkoutKey).toBeNull();
    expect(superseded.checkoutSupersededAt).not.toBeNull();
    // Its own provider expiry is kept, and nothing was sent to the provider.
    expect(superseded.checkoutExpiresAt).toEqual(old.payment.checkoutExpiresAt);
    expect(deactivate).not.toHaveBeenCalled();
  });

  it('in live mode a superseded link is deactivated at once, and only a confirmed INACTIVE counts', async () => {
    await setMode('live');
    const [user, c] = await Promise.all([buyer(), course(100)]);
    const old = await checkout(user.id, c.id);
    inspect.mockResolvedValueOnce({ status: 'ACTIVE', validUntil: at(TTL), amountCollected: 0 });
    await prisma.course.update({ where: { id: c.id }, data: { price: 500 } });
    await checkout(user.id, c.id);

    expect(deactivate).toHaveBeenCalledWith(old.payment.moyasarPaymentId);
    expect((await reload(old.payment.id)).linkDeactivatedAt).not.toBeNull();
    expect((await audits(old.payment.id)).map((a) => [a.mode, a.outcome])).toContainEqual(['live', 'deactivated']);
  });

  it('a coupon deactivated after checkout is not reused; its old link lives only until its own expiry', async () => {
    const [user, c, promo] = await Promise.all([buyer(), course(), coupon()]);
    const old = await checkout(user.id, c.id, promo.code);
    await prisma.coupon.update({ where: { id: promo.id }, data: { isActive: false } });

    await expect(checkout(user.id, c.id, promo.code)).rejects.toThrow('غير مفعّل');
    expect(createLink).toHaveBeenCalledTimes(1);
    expect((await reload(old.payment.id)).checkoutKey).not.toBeNull();

    // P-01 bound: after valid_until the provider is asked (read-only) and confirms.
    expect(await payments.expireStaleCheckouts(at(TTL + MIN))).toMatchObject({ confirmed: 1, deactivated: 0 });
    expect(inspect).toHaveBeenCalledWith(old.payment.moyasarPaymentId);
    expect(deactivate).not.toHaveBeenCalled();
  });

  // ───────────────────── coupon quota and abandoned checkouts (F-01) ─────────────────────

  it('an abandoned checkout holds the last slot until the provider confirms its expiry and the grace ends', async () => {
    const [abandoner, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const { payment } = await checkout(abandoner.id, c.id, limited.code);
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);

    // Expiry confirmed read-only: still held during the grace.
    expect(await payments.expireStaleCheckouts(at(TTL + MIN))).toMatchObject({ confirmed: 1, closed: 0 });
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);

    // Grace elapsed and a final read shows nothing collected: the slot returns.
    expect(await payments.expireStaleCheckouts(at(TTL + GRACE + 2 * MIN))).toMatchObject({ closed: 1 });
    const closed = await reload(payment.id);
    expect([closed.status, closed.checkoutKey]).toEqual(['FAILED', null]);
    expect(closed.checkoutClosedAt).not.toBeNull();
    expect(await slotFreeFor(limited.code, c.id)).toBe(true);
    expect(deactivate).not.toHaveBeenCalled();
    expect((await audits(payment.id)).map((a) => a.outcome)).toEqual(['confirmed_closed', 'released']);
  });

  it('the abandoning buyer is told about their open checkout, and can reuse it, instead of «already used»', async () => {
    const [user, c, other, promo] = await Promise.all([buyer(), course(), course(), coupon()]);
    const first = await checkout(user.id, c.id, promo.code);
    expect((await checkout(user.id, c.id, promo.code)).paymentUrl).toBe(first.paymentUrl);
    await expect(checkout(user.id, other.id, promo.code)).rejects.toThrow(OPEN_CHECKOUT_HOLD_MESSAGE);
  });

  it('a declined StreamPay attempt keeps the same link reusable, then is closed like any abandoned checkout', async () => {
    const [user, c, promo] = await Promise.all([buyer(), course(), coupon()]);
    const { payment, paymentUrl } = await checkout(user.id, c.id, promo.code);
    await webhook(payment, 'failed', 90);
    expect((await reload(payment.id)).status).toBe('FAILED');

    expect((await checkout(user.id, c.id, promo.code)).paymentUrl).toBe(paymentUrl);
    expect(createLink).toHaveBeenCalledTimes(1);

    await payments.expireStaleCheckouts(at(TTL + MIN));
    await payments.expireStaleCheckouts(at(TTL + GRACE + 2 * MIN));
    expect((await reload(payment.id)).checkoutClosedAt).not.toBeNull();
    await expect(checkout(user.id, c.id, promo.code)).resolves.toMatchObject({
      payment: { couponId: promo.id, status: 'PENDING' },
    });
  });

  // ───────────────────────── legacy links and the kill switch ─────────────────────────

  it('dry-run reports a legacy link once, with its provider state, and never modifies or releases it', async () => {
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const legacy = await legacyLink(user.id, c.id, limited.id);
    inspect.mockResolvedValue({ status: 'ACTIVE', validUntil: null, amountCollected: 0 });

    expect(await payments.expireStaleCheckouts(at(GRACE * 3))).toMatchObject({ reported: 1, deactivated: 0, closed: 0 });
    await payments.expireStaleCheckouts(at(GRACE * 3)); // reported once, not on every run
    expect(deactivate).not.toHaveBeenCalled();
    const found = (await audits(legacy.id)).filter((a) => a.outcome === 'would_deactivate');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ mode: 'dry-run', providerStatus: 'ACTIVE', detail: 'holds_coupon' });
    const unchanged = await reload(legacy.id);
    expect([unchanged.linkDeactivatedAt, unchanged.checkoutClosedAt]).toEqual([null, null]);
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);

    const report = await checkouts.lifecycleReport();
    expect(report.policy.mode).toBe('dry-run');
    expect(report.deactivation.legacyLinks).toBeGreaterThanOrEqual(1);
    expect(report.deactivation.legacyHoldingCoupons).toBeGreaterThanOrEqual(1);
    expect(report.deactivation.dryRunFindings.would_deactivate).toBeGreaterThanOrEqual(1);
    expect(report.legacySamples.map((row) => row.id)).toContain(legacy.id);
  });

  it('dry-run flags money collected on a legacy link it would have stopped', async () => {
    const [user, c] = await Promise.all([buyer(), course()]);
    const legacy = await legacyLink(user.id, c.id);
    inspect.mockResolvedValue({ status: 'COMPLETED', validUntil: null, amountCollected: 100 });
    await payments.expireStaleCheckouts(new Date());
    const [finding] = await audits(legacy.id);
    expect(finding).toMatchObject({ outcome: 'would_deactivate', providerStatus: 'COMPLETED' });
    expect(Number(finding!.amountCollected)).toBe(100);
    expect(finding!.detail).toContain('collected_at_provider');
  });

  it('live mode stops a legacy link, then releases its hold only after the grace and a clean final read', async () => {
    await setMode('live');
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const legacy = await legacyLink(user.id, c.id, limited.id);
    inspect.mockResolvedValueOnce({ status: 'ACTIVE', validUntil: at(TTL), amountCollected: 0 });

    expect(await payments.expireStaleCheckouts(new Date())).toMatchObject({ deactivated: 1, closed: 0 });
    expect(deactivate).toHaveBeenCalledWith(legacy.moyasarPaymentId);
    expect((await reload(legacy.id)).linkDeactivatedAt).not.toBeNull();
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);

    expect(await payments.expireStaleCheckouts(at(GRACE + MIN))).toMatchObject({ closed: 1 });
    expect(await slotFreeFor(limited.code, c.id)).toBe(true);
    expect((await audits(legacy.id)).map((a) => [a.phase, a.outcome])).toEqual([
      ['deactivate', 'deactivated'],
      ['release', 'released'],
    ]);
  });

  it('a sent but unconfirmed deactivation never counts as stopped and never releases the hold', async () => {
    await setMode('live');
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const legacy = await legacyLink(user.id, c.id, limited.id);
    deactivate.mockResolvedValue({ status: 'UNKNOWN', validUntil: null, amountCollected: null });
    inspect.mockResolvedValue({ status: 'ACTIVE', validUntil: new Date('2099-01-01T00:00:00Z'), amountCollected: 0 });

    await payments.expireStaleCheckouts(new Date());
    await payments.expireStaleCheckouts(at(2 * GRACE));
    const row = await reload(legacy.id);
    expect([row.linkDeactivatedAt, row.linkDeactivationError]).toEqual([null, null]);
    expect(row.linkCheckLastError).toContain('unconfirmed_deactivation');
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
    expect((await audits(legacy.id)).map((a) => a.outcome)).toEqual(['retry_scheduled']);
  });

  it('the kill switch stops everything: no provider call, no release', async () => {
    await setMode('off');
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    await checkout(user.id, c.id, limited.code);
    await legacyLink(user.id, (await course()).id);
    expect(await payments.expireStaleCheckouts(at(10 * GRACE))).toEqual({
      mode: 'off', deactivated: 0, reported: 0, confirmed: 0, closed: 0, deferred: 0,
    });
    expect(inspect).not.toHaveBeenCalled();
    expect(deactivate).not.toHaveBeenCalled();
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
  });

  // ───────────────────────── provider anomalies and failures ─────────────────────────

  it('a provider that refuses to stop a link keeps the reservation and alerts admins once, without retrying', async () => {
    await setMode('live');
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const legacy = await legacyLink(user.id, c.id, limited.id);
    inspect.mockResolvedValue({ status: 'ACTIVE', validUntil: new Date('2099-01-01T00:00:00Z'), amountCollected: 0 });
    deactivate.mockRejectedValue(new GatewayRequestRejectedError('link already completed'));

    await payments.expireStaleCheckouts(new Date());
    await payments.expireStaleCheckouts(at(GRACE + MIN));
    await payments.expireStaleCheckouts(at(2 * GRACE));

    const flagged = await reload(legacy.id);
    expect(flagged.linkDeactivationError).toBe('rejected_by_gateway');
    expect([flagged.linkDeactivatedAt, flagged.checkoutClosedAt]).toEqual([null, null]);
    expect(deactivate).toHaveBeenCalledTimes(1);
    expect(notifyAdmins).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeKey: `payment:${legacy.id}:link-review:rejected_by_gateway` }),
    );
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
  });

  it('a link the provider still reports active after its expiry is flagged, not released', async () => {
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const { payment } = await checkout(user.id, c.id, limited.code);
    inspect.mockResolvedValue({ status: 'ACTIVE', validUntil: at(7 * 24 * HOUR), amountCollected: 0 });

    await payments.expireStaleCheckouts(at(TTL + MIN));
    await payments.expireStaleCheckouts(at(TTL + 2 * GRACE));
    const flagged = await reload(payment.id);
    expect([flagged.linkDeactivationError, flagged.checkoutClosedAt]).toEqual(['still_active_after_expiry', null]);
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
  });

  it('money collected on a link at release time blocks the release and is escalated', async () => {
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const { payment } = await checkout(user.id, c.id, limited.code);
    await payments.expireStaleCheckouts(at(TTL + MIN)); // confirmed closed, nothing collected yet
    inspect.mockResolvedValue({ status: 'INACTIVE', validUntil: null, amountCollected: 90 });

    await payments.expireStaleCheckouts(at(TTL + GRACE + 2 * MIN));
    const held = await reload(payment.id);
    expect([held.checkoutClosedAt, held.linkDeactivationError]).toEqual([null, 'collected_at_provider']);
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
    expect(notifyAdmins).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeKey: `payment:${payment.id}:link-review:collected_at_provider` }),
    );
  });

  it('a transient provider outage changes nothing and is retried after its backoff, not on every run', async () => {
    const [user, c] = await Promise.all([buyer(), course()]);
    const { payment } = await checkout(user.id, c.id);
    inspect.mockRejectedValueOnce(new GatewayUnavailableError('StreamPay 503', 503));

    expect(await payments.expireStaleCheckouts(at(TTL + MIN))).toMatchObject({ confirmed: 0, deferred: 1 });
    const deferred = await reload(payment.id);
    expect([deferred.linkDeactivatedAt, deferred.linkCheckAttempts]).toEqual([null, 1]);
    // Not due one minute later (5-minute backoff): nothing re-selected, no new audit.
    expect(await payments.expireStaleCheckouts(at(TTL + 2 * MIN))).toMatchObject({ confirmed: 0, deferred: 0 });
    expect(await payments.expireStaleCheckouts(at(TTL + 7 * MIN))).toMatchObject({ confirmed: 1 });
    const done = await reload(payment.id);
    expect([done.linkCheckAttempts, done.linkCheckNextAt]).toEqual([0, null]);
    expect((await audits(payment.id)).map((a) => a.outcome)).toEqual(['retry_scheduled', 'confirmed_closed']);
  });

  // ───────────────────────── B2: unverified provider state ─────────────────────────

  it('an incomplete provider response (UNKNOWN) never releases, never flags, and escalates once after bounded retries', async () => {
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const { payment } = await checkout(user.id, c.id, limited.code);
    inspect.mockResolvedValue({ status: 'UNKNOWN', validUntil: null, amountCollected: null });

    let when = at(TTL + MIN);
    for (let run = 0; run < 14; run += 1) {
      await payments.expireStaleCheckouts(when);
      const row = await reload(payment.id);
      when = new Date((row.linkCheckNextAt ?? when).getTime() + 1_000);
    }
    const row = await reload(payment.id);
    expect(row.linkDeactivationError).toBeNull();
    expect(row.linkDeactivatedAt).toBeNull();
    expect(row.linkCheckEscalatedAt).not.toBeNull();
    expect(row.linkCheckAttempts).toBe(12);
    expect(row.linkCheckNextAt).toBeNull();
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
    // Bounded audit growth: the first deferral and the escalation, not one per attempt.
    expect((await audits(payment.id)).map((a) => a.outcome)).toEqual(['retry_scheduled', 'escalated_unresolved']);
    const summaries = notifyAdmins.mock.calls.filter(([n]) =>
      String(n.dedupeKey).startsWith('checkout-lifecycle:summary:escalated_unresolved'),
    );
    expect(summaries.length).toBeGreaterThanOrEqual(1);
    expect(notifyAdmins.mock.calls.some(([n]) => String(n.dedupeKey).includes(`payment:${payment.id}:link-review`))).toBe(false);
  });

  it('ACTIVE without valid_until is unverified, not "still active" — no false-positive flag', async () => {
    const [user, c] = await Promise.all([buyer(), course()]);
    const { payment } = await checkout(user.id, c.id);
    inspect.mockResolvedValue({ status: 'ACTIVE', validUntil: null, amountCollected: 0 });
    await payments.expireStaleCheckouts(at(TTL + MIN));
    const row = await reload(payment.id);
    expect([row.linkDeactivationError, row.linkDeactivatedAt, row.linkCheckAttempts]).toEqual([null, null, 1]);
  });

  it('an unknown collected amount at release time defers the release', async () => {
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const { payment } = await checkout(user.id, c.id, limited.code);
    await payments.expireStaleCheckouts(at(TTL + MIN)); // confirmed closed
    inspect.mockResolvedValue({ status: 'INACTIVE', validUntil: null, amountCollected: null });
    await payments.expireStaleCheckouts(at(TTL + GRACE + 2 * MIN));
    const row = await reload(payment.id);
    expect([row.checkoutClosedAt, row.linkDeactivationError, row.linkCheckLastError]).toEqual([null, null, 'unverified_collected']);
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
  });

  it.each([
    { status: 'UNKNOWN', validUntil: null, amountCollected: 0 },
    { status: 'UNKNOWN', validUntil: null, amountCollected: null },
    { status: 'ACTIVE', validUntil: null, amountCollected: 0 },
    { status: 'ACTIVE', validUntil: new Date('2099-01-01T00:00:00Z'), amountCollected: 0 },
    { status: 'ACTIVE', validUntil: new Date('2099-01-01T00:00:00Z'), amountCollected: null },
  ] as PaymentLinkState[])('a previously closed link is never released when its final state becomes $status / $validUntil', async (state) => {
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const { payment } = await checkout(user.id, c.id, limited.code);
    await payments.expireStaleCheckouts(at(TTL + MIN));
    inspect.mockResolvedValue(state);
    await payments.expireStaleCheckouts(at(TTL + GRACE + 2 * MIN));
    const row = await reload(payment.id);
    expect(row.checkoutClosedAt).toBeNull();
    expect(row.linkDeactivatedAt).toBeNull();
    expect(row.linkCheckLastError).toBe('unverified_closure_at_release');
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
  });

  it.each(['reactivated', 'unknown', 'reactivated_unknown_collection', 'unknown_collection'] as const)(
    'a %s final state invalidates old closure proof and requires a fresh grace before release',
    async (finalState) => {
      const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
      const { payment } = await checkout(user.id, c.id, limited.code);
      const initialConfirmation = at(TTL + MIN);
      await payments.expireStaleCheckouts(initialConfirmation);
      const oldClosedAt = (await reload(payment.id)).linkDeactivatedAt;
      expect(oldClosedAt).not.toBeNull();

      const finalCheck = at(TTL + GRACE + 2 * MIN);
      const newProviderExpiry = new Date(finalCheck.getTime() + HOUR);
      const reactivated = finalState.startsWith('reactivated');
      const amountCollected = finalState.includes('collection') ? null : 0;
      inspect.mockResolvedValue(reactivated
        ? { status: 'ACTIVE', validUntil: newProviderExpiry, amountCollected }
        : { status: 'UNKNOWN', validUntil: null, amountCollected });
      await payments.expireStaleCheckouts(finalCheck);
      const invalidated = await reload(payment.id);
      expect(invalidated.linkDeactivatedAt).toBeNull();
      expect(invalidated.checkoutClosedAt).toBeNull();
      expect(await slotFreeFor(limited.code, c.id)).toBe(false);

      // After backoff, only new provider closure evidence may start the grace.
      const reconfirmAt = reactivated
        ? new Date(newProviderExpiry.getTime() + MIN)
        : new Date(invalidated.linkCheckNextAt!.getTime() + 1_000);
      inspect.mockResolvedValue(reactivated
        ? { status: 'ACTIVE', validUntil: newProviderExpiry, amountCollected: 0 }
        : CLOSED);
      expect(await payments.expireStaleCheckouts(reconfirmAt)).toMatchObject({ confirmed: 1, closed: 0 });
      const reconfirmed = await reload(payment.id);
      const freshClosedAt = reactivated ? newProviderExpiry : reconfirmAt;
      expect(reconfirmed.linkDeactivatedAt).toEqual(freshClosedAt);
      expect(reconfirmed.linkDeactivatedAt!.getTime()).toBeGreaterThan(oldClosedAt!.getTime());
      expect(reconfirmed.checkoutClosedAt).toBeNull();

      const justBeforeFreshGrace = new Date(freshClosedAt.getTime() + GRACE - 1);
      expect(await payments.expireStaleCheckouts(justBeforeFreshGrace)).toMatchObject({ closed: 0 });
      expect(await slotFreeFor(limited.code, c.id)).toBe(false);
      const afterFreshGrace = new Date(freshClosedAt.getTime() + GRACE + MIN);
      expect(await payments.expireStaleCheckouts(afterFreshGrace)).toMatchObject({ closed: 1 });
      expect((await reload(payment.id)).checkoutClosedAt).not.toBeNull();
      expect(await slotFreeFor(limited.code, c.id)).toBe(true);
    },
  );

  it.each(['ACTIVE', 'COMPLETED'] as const)(
    'a newer expired provider validity on final %s read invalidates old proof and earns its own grace',
    async (status) => {
      const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
      const { payment } = await checkout(user.id, c.id, limited.code);
      await payments.expireStaleCheckouts(at(TTL + MIN));
      const firstProof = (await reload(payment.id)).linkDeactivatedAt!;
      expect(firstProof).not.toBeNull();
      const finalCheck = new Date(firstProof.getTime() + GRACE + MIN);
      // The extended validity has already expired by the final read, but the
      // old proof cannot cover payments begun during that extension.
      const extendedExpiry = new Date(finalCheck.getTime() - MIN);
      expect(extendedExpiry.getTime()).toBeGreaterThan(firstProof.getTime());
      inspect.mockResolvedValue({ status, validUntil: extendedExpiry, amountCollected: 0 });
      expect(await payments.expireStaleCheckouts(finalCheck)).toMatchObject({ closed: 0, deferred: 1 });
      const invalidated = await reload(payment.id);
      expect([invalidated.linkDeactivatedAt, invalidated.checkoutClosedAt]).toEqual([null, null]);
      expect(invalidated.linkCheckLastError).toBe('newer_provider_expiry_at_release');
      expect(invalidated.linkCheckNextAt).not.toBeNull();
      expect(await slotFreeFor(limited.code, c.id)).toBe(false);

      const reconfirmAt = new Date(invalidated.linkCheckNextAt!.getTime() + 1_000);
      expect(await payments.expireStaleCheckouts(reconfirmAt)).toMatchObject({ confirmed: 1, closed: 0 });
      const reconfirmed = await reload(payment.id);
      expect(reconfirmed.linkDeactivatedAt).not.toBeNull();
      expect(reconfirmed.linkDeactivatedAt!.getTime()).toBeGreaterThan(firstProof.getTime());
      expect(reconfirmed.linkDeactivatedAt!.getTime()).toBeGreaterThanOrEqual(extendedExpiry.getTime());
      expect(reconfirmed.checkoutClosedAt).toBeNull();
      const freshGraceEnds = reconfirmed.linkDeactivatedAt!.getTime() + GRACE;
      expect(await payments.expireStaleCheckouts(new Date(freshGraceEnds - MIN))).toMatchObject({ closed: 0 });
      expect(await slotFreeFor(limited.code, c.id)).toBe(false);
      inspect.mockClear();
      expect(await payments.expireStaleCheckouts(new Date(freshGraceEnds + MIN))).toMatchObject({ closed: 1 });
      expect(inspect).toHaveBeenCalledWith(payment.moyasarPaymentId);
      expect((await reload(payment.id)).checkoutClosedAt).not.toBeNull();
      expect(await slotFreeFor(limited.code, c.id)).toBe(true);
      expect(deactivate).not.toHaveBeenCalled();
    },
  );

  // ───────────────────────── B3: error classes, fairness, single worker ─────────────────────────

  it('COMPLETED with expired provider validity and exactly zero collected starts grace and releases only after a fresh zero read', async () => {
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const { payment } = await checkout(user.id, c.id, limited.code);
    const expired: PaymentLinkState = {
      status: 'COMPLETED', validUntil: payment.checkoutExpiresAt, amountCollected: 0,
    };
    inspect.mockResolvedValue(expired);
    expect(await payments.expireStaleCheckouts(at(TTL + MIN))).toMatchObject({ confirmed: 1, closed: 0 });
    const confirmed = await reload(payment.id);
    expect(confirmed.linkDeactivatedAt).not.toBeNull();
    expect(confirmed.linkDeactivationError).toBeNull();
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
    expect(deactivate).not.toHaveBeenCalled();
    expect(inspect).toHaveBeenCalledTimes(1);

    const graceEnds = confirmed.linkDeactivatedAt!.getTime() + GRACE;
    expect(await payments.expireStaleCheckouts(new Date(graceEnds - 1))).toMatchObject({ closed: 0 });
    expect(inspect).toHaveBeenCalledTimes(1);
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
    expect(await payments.expireStaleCheckouts(new Date(graceEnds + MIN))).toMatchObject({ closed: 1 });
    expect(inspect).toHaveBeenCalledTimes(2);
    expect((await reload(payment.id)).checkoutClosedAt).not.toBeNull();
    expect(await slotFreeFor(limited.code, c.id)).toBe(true);
    expect((await audits(payment.id)).map((row) => row.outcome)).toEqual(['confirmed_closed', 'released']);
  });

  it.each([
    { label: 'positive collected amount', collected: 90, expiry: 'past' },
    { label: 'unknown collected amount', collected: null, expiry: 'past' },
    { label: 'future provider validity', collected: 0, expiry: 'future' },
    { label: 'missing provider validity', collected: 0, expiry: 'missing' },
  ] as const)('COMPLETED with $label never proves expiry or releases a coupon', async ({ collected, expiry }) => {
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const { payment } = await checkout(user.id, c.id, limited.code);
    inspect.mockResolvedValue({
      status: 'COMPLETED',
      validUntil: expiry === 'past' ? payment.checkoutExpiresAt : expiry === 'future' ? at(7 * GRACE) : null,
      amountCollected: collected,
    });
    await payments.expireStaleCheckouts(at(TTL + MIN));
    await payments.expireStaleCheckouts(at(TTL + 2 * GRACE));
    const retained = await reload(payment.id);
    expect(retained.linkDeactivatedAt).toBeNull();
    expect(retained.checkoutClosedAt).toBeNull();
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
    expect(deactivate).not.toHaveBeenCalled();
    expect((await audits(payment.id)).some((row) => row.outcome === 'released')).toBe(false);
    if (collected !== null && collected > 0) {
      expect(retained.linkDeactivationError).not.toBeNull();
    }
  });

  it.each([
    { label: 'positive collection', collected: 90, expiry: 'past' },
    { label: 'unknown collection', collected: null, expiry: 'past' },
    { label: 'renewed provider validity', collected: 0, expiry: 'future' },
    { label: 'missing provider validity', collected: 0, expiry: 'missing' },
  ] as const)('a final COMPLETED read with $label invalidates earlier expiry proof and keeps the hold', async ({ collected, expiry }) => {
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const { payment } = await checkout(user.id, c.id, limited.code);
    inspect.mockResolvedValue({ status: 'COMPLETED', validUntil: payment.checkoutExpiresAt, amountCollected: 0 });
    await payments.expireStaleCheckouts(at(TTL + MIN));
    const confirmed = await reload(payment.id);
    expect(confirmed.linkDeactivatedAt).not.toBeNull();
    inspect.mockResolvedValue({
      status: 'COMPLETED',
      validUntil: expiry === 'past' ? payment.checkoutExpiresAt : expiry === 'future' ? at(7 * GRACE) : null,
      amountCollected: collected,
    });
    await payments.expireStaleCheckouts(new Date(confirmed.linkDeactivatedAt!.getTime() + GRACE + MIN));
    const invalidated = await reload(payment.id);
    expect(invalidated.checkoutClosedAt).toBeNull();
    expect(invalidated.linkDeactivatedAt).toBeNull();
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
    expect(deactivate).not.toHaveBeenCalled();
  });

  it.each(['INACTIVE', 'ACTIVE', 'COMPLETED'] as const)(
    'live reconciliation reads an already closed legacy %s link without PATCH',
    async (status) => {
      await setMode('live');
      const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
      const legacy = await legacyLink(user.id, c.id, limited.id);
      inspect.mockResolvedValue({ status, validUntil: status === 'INACTIVE' ? null : at(-MIN), amountCollected: 0 });
      await payments.expireStaleCheckouts(new Date());
      expect(inspect).toHaveBeenCalledWith(legacy.moyasarPaymentId);
      expect(deactivate).not.toHaveBeenCalled();
      expect((await reload(legacy.id)).linkDeactivatedAt).not.toBeNull();
      expect((await reload(legacy.id)).checkoutClosedAt).toBeNull();
      expect(await slotFreeFor(limited.code, c.id)).toBe(false);
    },
  );

  it('live reconciliation reviews positive collected money before attempting any PATCH', async () => {
    await setMode('live');
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const legacy = await legacyLink(user.id, c.id, limited.id);
    inspect.mockResolvedValue({ status: 'ACTIVE', validUntil: at(TTL), amountCollected: 90 });
    await payments.expireStaleCheckouts(new Date());
    expect(deactivate).not.toHaveBeenCalled();
    const retained = await reload(legacy.id);
    expect(retained.linkDeactivationError).not.toBeNull();
    expect([retained.linkDeactivatedAt, retained.checkoutClosedAt]).toEqual([null, null]);
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
  });

  it('PATCH 403 is reconciled by exactly one fresh COMPLETED zero expired read without pausing provider authentication', async () => {
    await setMode('live');
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const legacy = await legacyLink(user.id, c.id, limited.id);
    inspect.mockResolvedValueOnce({ status: 'ACTIVE', validUntil: at(TTL), amountCollected: 0 })
      .mockResolvedValue({ status: 'COMPLETED', validUntil: at(-MIN), amountCollected: 0 });
    deactivate.mockRejectedValueOnce(new GatewayRequestRejectedError('completed links cannot be modified', 403));
    const now = new Date();
    const result = await payments.expireStaleCheckouts(now);
    expect(result).not.toHaveProperty('skipped');
    expect(deactivate).toHaveBeenCalledTimes(1);
    expect(inspect).toHaveBeenCalledTimes(2);
    const confirmed = await reload(legacy.id);
    expect(confirmed.linkDeactivatedAt).not.toBeNull();
    expect(confirmed.linkDeactivationError).toBeNull();
    expect(confirmed.checkoutClosedAt).toBeNull();
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
    expect(await prisma.setting.findUnique({ where: { key: 'internal.checkout.providerAuthPauseUntil' } })).toBeNull();
    expect(notifyAdmins.mock.calls.some(([n]) => String(n.dedupeKey).startsWith('payment-provider:auth-incident'))).toBe(false);
    expect(await payments.expireStaleCheckouts(new Date(confirmed.linkDeactivatedAt!.getTime() + GRACE + MIN)))
      .toMatchObject({ closed: 1 });
    expect(await slotFreeFor(limited.code, c.id)).toBe(true);
    expect(deactivate).toHaveBeenCalledTimes(1);
  });

  it('a link expiring during PATCH 403 recovery uses the fresh wall clock and starts a fresh grace without an auth pause', async () => {
    await setMode('live');
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const legacy = await legacyLink(user.id, c.id, limited.id);
    const jobNow = new Date();
    const providerExpiry = new Date(jobNow.getTime() + MIN);
    let wallClock = jobNow.getTime();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => wallClock);
    try {
      inspect.mockResolvedValueOnce({ status: 'ACTIVE', validUntil: providerExpiry, amountCollected: 0 })
        .mockResolvedValue({ status: 'COMPLETED', validUntil: providerExpiry, amountCollected: 0 });
      deactivate.mockImplementationOnce(async () => {
        // The provider expires the link while processing PATCH. The job's
        // original timestamp is now stale when the fresh GET comes back.
        wallClock = providerExpiry.getTime() + MIN;
        throw new GatewayRequestRejectedError('link expired during modification', 403);
      });
      expect(await payments.expireStaleCheckouts(jobNow)).not.toHaveProperty('skipped');
      expect(jobNow.getTime()).toBeLessThan(providerExpiry.getTime());
      expect(providerExpiry.getTime()).toBeLessThan(wallClock);
      expect(inspect).toHaveBeenCalledTimes(2);
      expect(deactivate).toHaveBeenCalledTimes(1);
      const confirmed = await reload(legacy.id);
      expect(confirmed.linkDeactivatedAt?.getTime()).toBe(wallClock);
      expect(confirmed.linkDeactivatedAt!.getTime()).toBeGreaterThanOrEqual(providerExpiry.getTime());
      expect([confirmed.checkoutClosedAt, confirmed.linkDeactivationError]).toEqual([null, null]);
      expect(await slotFreeFor(limited.code, c.id)).toBe(false);
      expect(await prisma.setting.findUnique({ where: { key: 'internal.checkout.providerAuthPauseUntil' } })).toBeNull();
      expect(notifyAdmins.mock.calls.some(([n]) => String(n.dedupeKey).startsWith('payment-provider:auth-incident'))).toBe(false);
      expect(await payments.expireStaleCheckouts(new Date(wallClock + GRACE - 1))).toMatchObject({ closed: 0 });
      expect(await slotFreeFor(limited.code, c.id)).toBe(false);
      expect(inspect).toHaveBeenCalledTimes(2);
      expect(deactivate).toHaveBeenCalledTimes(1);
    } finally {
      clock.mockRestore();
    }
  });

  it.each(['ACTIVE', 'UNKNOWN'] as const)(
    'PATCH 403 followed by fresh %s retains the hold and preserves the auth incident pause',
    async (status) => {
      await setMode('live');
      const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
      const legacy = await legacyLink(user.id, c.id, limited.id);
      inspect.mockResolvedValueOnce({ status: 'ACTIVE', validUntil: at(TTL), amountCollected: 0 })
        .mockResolvedValue({ status, validUntil: status === 'ACTIVE' ? at(TTL) : null, amountCollected: status === 'ACTIVE' ? 0 : null });
      deactivate.mockRejectedValueOnce(new GatewayRequestRejectedError('StreamPay 403', 403));
      expect(await payments.expireStaleCheckouts(new Date())).toMatchObject({ skipped: 'integration_paused' });
      expect(deactivate).toHaveBeenCalledTimes(1);
      expect(inspect).toHaveBeenCalledTimes(2);
      const retained = await reload(legacy.id);
      expect([retained.linkDeactivatedAt, retained.checkoutClosedAt, retained.linkDeactivationError]).toEqual([null, null, null]);
      expect(await slotFreeFor(limited.code, c.id)).toBe(false);
      expect(await prisma.setting.findUnique({ where: { key: 'internal.checkout.providerAuthPauseUntil' } })).not.toBeNull();
      expect(notifyAdmins.mock.calls.filter(([n]) => String(n.dedupeKey).startsWith('payment-provider:auth-incident'))).toHaveLength(1);
    },
  );

  it.each(['initial inspection', 'inspection after PATCH 403'] as const)(
    'a 403 on %s remains an auth incident and cannot establish closure',
    async (stage) => {
      await setMode('live');
      const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
      const legacy = await legacyLink(user.id, c.id, limited.id);
      inspect.mockRejectedValue(new GatewayRequestRejectedError('inspect forbidden', 403));
      if (stage === 'inspection after PATCH 403') {
        inspect.mockResolvedValueOnce({ status: 'ACTIVE', validUntil: at(TTL), amountCollected: 0 });
        deactivate.mockRejectedValueOnce(new GatewayRequestRejectedError('PATCH forbidden', 403));
      }
      expect(await payments.expireStaleCheckouts(new Date())).toMatchObject({ skipped: 'integration_paused' });
      expect(deactivate).toHaveBeenCalledTimes(stage === 'initial inspection' ? 0 : 1);
      expect(inspect).toHaveBeenCalledTimes(stage === 'initial inspection' ? 1 : 2);
      const retained = await reload(legacy.id);
      expect([retained.linkDeactivatedAt, retained.checkoutClosedAt, retained.linkDeactivationError]).toEqual([null, null, null]);
      expect(await slotFreeFor(limited.code, c.id)).toBe(false);
      expect(await prisma.setting.findUnique({ where: { key: 'internal.checkout.providerAuthPauseUntil' } })).not.toBeNull();
    },
  );

  it('a 404 is reconciled manually: flagged once, never re-selected, one summary alert — never read as "nothing collected"', async () => {
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const { payment } = await checkout(user.id, c.id, limited.code);
    inspect.mockRejectedValue(new GatewayRequestRejectedError('StreamPay 404', 404));

    await payments.expireStaleCheckouts(at(TTL + MIN));
    await payments.expireStaleCheckouts(at(TTL + 2 * GRACE));
    const row = await reload(payment.id);
    expect([row.linkDeactivationError, row.checkoutClosedAt]).toEqual(['link_not_found', null]);
    expect(inspect).toHaveBeenCalledTimes(1);
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
    expect(notifyAdmins.mock.calls.filter(([n]) => String(n.dedupeKey).startsWith('checkout-lifecycle:summary:link_not_found'))).toHaveLength(1);
  });

  it('401/403 is an integration incident: the run stops, nothing is recorded per payment, checks pause and resume', async () => {
    const [user, c] = await Promise.all([buyer(), course()]);
    const { payment } = await checkout(user.id, c.id);
    inspect.mockRejectedValue(new GatewayRequestRejectedError('StreamPay 401', 401));

    const when = at(TTL + MIN);
    expect(await payments.expireStaleCheckouts(when)).toMatchObject({ skipped: 'integration_paused' });
    const untouched = await reload(payment.id);
    expect([untouched.linkCheckAttempts, untouched.linkDeactivationError]).toEqual([0, null]);
    expect(notifyAdmins.mock.calls.filter(([n]) => String(n.dedupeKey).startsWith('payment-provider:auth-incident'))).toHaveLength(1);

    inspect.mockClear();
    // A restarted/second instance has no in-memory pause but must still obey
    // the incident stored under the database-wide singleton lock.
    (payments as unknown as { providerPausedUntil: number }).providerPausedUntil = 0;
    expect(await payments.expireStaleCheckouts(new Date(when.getTime() + MIN))).toMatchObject({ skipped: 'integration_paused' });
    expect(inspect).not.toHaveBeenCalled();

    expect(await payments.expireStaleCheckouts(new Date(when.getTime() + 31 * MIN))).toMatchObject({ skipped: 'integration_paused' });
    const alerts = notifyAdmins.mock.calls.filter(([n]) => String(n.dedupeKey).startsWith('payment-provider:auth-incident'));
    expect(alerts).toHaveLength(2);
    expect(alerts[1][0].dedupeKey).toBe(alerts[0][0].dedupeKey);
    inspect.mockResolvedValue(CLOSED);
    expect(await payments.expireStaleCheckouts(new Date(when.getTime() + 62 * MIN))).toMatchObject({ confirmed: 1 });
  });

  it('failing links cannot starve newer checkouts (fair selection)', async () => {
    await configure({ 'payments.checkout.linkDeactivationBatchSize': 2 });
    try {
      const failing = await Promise.all(
        [1, 2].map(async () => (await checkout((await buyer()).id, (await course()).id)).payment),
      );
      const fresh = (await checkout((await buyer()).id, (await course()).id)).payment;
      // Make the failing ones the oldest.
      for (const [index, row] of failing.entries()) {
        await prisma.payment.update({ where: { id: row.id }, data: { createdAt: at(-(index + 10) * MIN) } });
      }
      const failingLinks = new Set(failing.map((row) => row.moyasarPaymentId));
      inspect.mockImplementation(async (link: string) => {
        if (failingLinks.has(link)) throw new GatewayUnavailableError('StreamPay 503', 503);
        return CLOSED;
      });

      await payments.expireStaleCheckouts(at(TTL + MIN)); // the two oldest fail and are deferred
      await payments.expireStaleCheckouts(at(TTL + 2 * MIN)); // the newer one is now selected
      expect((await reload(fresh.id)).linkDeactivatedAt).not.toBeNull();
    } finally {
      await configure({ 'payments.checkout.linkDeactivationBatchSize': 25 });
    }
  });

  it('only one worker runs the job at a time; a concurrent run is skipped', async () => {
    const [user, c] = await Promise.all([buyer(), course()]);
    await checkout(user.id, c.id);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let entered!: () => void;
    const inside = new Promise<void>((resolve) => (entered = resolve));
    inspect.mockImplementation(async () => {
      entered();
      await gate;
      return CLOSED;
    });

    const first = payments.expireStaleCheckouts(at(TTL + MIN));
    await inside;
    const second = await payments.expireStaleCheckouts(at(TTL + MIN));
    release();
    expect(second).toMatchObject({ skipped: 'another_worker' });
    expect(await first).toMatchObject({ confirmed: 1 });
    expect(inspect).toHaveBeenCalledTimes(1);
  });

  it('a late payment on a replaced link is settled but surfaced as a duplicate for review', async () => {
    const [user, c] = await Promise.all([buyer(), course(100)]);
    const old = await checkout(user.id, c.id);
    await prisma.course.update({ where: { id: c.id }, data: { price: 120 } });
    const fresh = await checkout(user.id, c.id);
    await webhook(fresh.payment, 'paid', 120);
    await webhook(old.payment, 'paid', 100); // the replaced link was mid-payment

    const late = await reload(old.payment.id);
    expect(late.status).toBe('PAID');
    expect(late.metadata).toMatchObject({ duplicateOfPaymentId: fresh.payment.id });
    expect(notifyAdmins).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeKey: `payment:${old.payment.id}:payment-overlap` }),
    );
    expect(await prisma.enrollment.count({ where: { studentId: user.id, courseId: c.id, status: 'ACTIVE' } })).toBe(1);
  });

  it('an uncertain gateway creation retains its hold and escalates even after expiry and grace', async () => {
    const [user, c, limited] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    createLink.mockRejectedValueOnce(new Error('timeout after request was sent'));
    await expect(checkout(user.id, c.id, limited.code)).rejects.toThrow();
    const failed = await prisma.payment.findFirstOrThrow({ where: { userId: user.id } });
    expect([failed.status, failed.checkoutKey, failed.moyasarPaymentId]).toEqual(['FAILED', null, null]);

    await payments.expireStaleCheckouts(at(TTL + MIN));
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
    await payments.expireStaleCheckouts(at(TTL + GRACE + 2 * MIN));
    expect(await slotFreeFor(limited.code, c.id)).toBe(false);
    expect((await reload(failed.id)).linkDeactivationError).toBe('unverified_creation');
    expect((await audits(failed.id)).map((a) => a.outcome)).toEqual(['unverified_creation']);
    await payments.expireStaleCheckouts(at(TTL + GRACE + 3 * MIN));
    expect((await audits(failed.id))).toHaveLength(1);
  });

  // ───────────────────────── delayed and duplicated settlement ─────────────────────────

  it('a payment completing after the confirmed expiry but within the grace settles normally', async () => {
    const [user, c, promo] = await Promise.all([buyer(), course(), coupon({ maxRedemptions: 1 })]);
    const { payment } = await checkout(user.id, c.id, promo.code);
    await payments.expireStaleCheckouts(at(TTL + MIN));
    await webhook(payment, 'paid', 90);

    const settled = await reload(payment.id);
    expect([settled.status, settled.checkoutClosedAt]).toEqual(['PAID', null]);
    expect(settled.metadata).not.toHaveProperty('lateSettlementAt');
    expect(await prisma.couponRedemption.count({ where: { couponId: promo.id } })).toBe(1);
    await payments.expireStaleCheckouts(at(TTL + GRACE + 2 * MIN));
    expect((await reload(payment.id)).status).toBe('PAID');
  });

  it('a payment completing after its reservation was released is granted, flagged and reported — never silently over quota', async () => {
    const [abandoner, taker, c, limited] = await Promise.all([
      buyer(), buyer(), course(), coupon({ maxRedemptions: 1 }),
    ]);
    const { payment } = await checkout(abandoner.id, c.id, limited.code);
    await payments.expireStaleCheckouts(at(TTL + MIN));
    await payments.expireStaleCheckouts(at(TTL + GRACE + 2 * MIN));

    const taken = await checkout(taker.id, c.id, limited.code);
    await webhook(taken.payment, 'paid', 90);
    await webhook(payment, 'paid', 90);
    await webhook(payment, 'paid', 90); // duplicated delivery

    const late = await reload(payment.id);
    expect(late.status).toBe('PAID');
    expect(late.metadata).toMatchObject({ couponOverQuota: true });
    expect(late.metadata).toHaveProperty('lateSettlementAt');
    expect(await prisma.enrollment.count({ where: { studentId: abandoner.id, courseId: c.id, status: 'ACTIVE' } })).toBe(1);
    expect(await prisma.couponRedemption.count({ where: { paymentId: payment.id } })).toBe(1);
    expect(notifyAdmins).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeKey: `payment:${payment.id}:late-settlement` }),
    );
    expect(await prisma.paymentRefundAudit.count({ where: { paymentId: payment.id } })).toBe(0);
  });

  it('duplicate webhook events settle once: one enrollment, one redemption, open key released', async () => {
    const [user, c, promo] = await Promise.all([buyer(), course(), coupon()]);
    const { payment } = await checkout(user.id, c.id, promo.code);
    await Promise.allSettled([webhook(payment, 'paid', 90), webhook(payment, 'paid', 90)]);
    await webhook(payment, 'paid', 90);

    const settled = await reload(payment.id);
    expect([settled.status, settled.checkoutKey]).toEqual(['PAID', null]);
    expect(await prisma.couponRedemption.count({ where: { paymentId: payment.id } })).toBe(1);
    expect(await prisma.enrollment.count({ where: { studentId: user.id, courseId: c.id } })).toBe(1);
  });
});
