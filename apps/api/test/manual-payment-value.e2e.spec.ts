import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { Payment } from '@prisma/client';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { GatewayUnavailableError } from '../src/modules/payments/providers/gateway-errors';
import {
  PAYMENT_PROVIDER,
  type IPaymentProvider,
  type VerifiedWebhook,
} from '../src/modules/payments/providers/payment-provider.interface';
import {
  BOOTSTRAP_TOKEN,
  applyTestEnv,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  registerAndVerify,
  resetTestSchema,
  unwrap,
} from './e2e-setup';

/**
 * F-04 over HTTP with real roles: `finance:record` records money that arrived;
 * it cannot open a paid bootcamp for less than the server-calculated price.
 * Below that price is an access decision (`access:grant`) with a written reason.
 */
const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('manual payment value authorization — F-04 (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let adminToken = '';
  let financeToken = '';
  let courseId = '';
  let payments: PaymentsService;
  let provider: IPaymentProvider;
  let inspect: MockInstance<NonNullable<IPaymentProvider['inspectPaymentLink']>>;
  let notifyAdmins: MockInstance<NotificationsService['notifyAdmins']>;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    payments = app.get(PaymentsService);
    provider = app.get(PAYMENT_PROVIDER);
    // Only the gateway's network boundary is mocked. HTTP guards, monetary
    // validation, advisory locks, settlement and notifications use the real DB.
    vi.spyOn(provider, 'createPayment').mockImplementation(async () => {
      const id = randomUUID();
      return { providerPaymentId: id, paymentUrl: `https://provider.test/${id}` };
    });
    inspect = vi.spyOn(provider as Required<IPaymentProvider>, 'inspectPaymentLink');
    vi.spyOn(provider as Required<IPaymentProvider>, 'deactivatePaymentLink')
      .mockRejectedValue(new Error('manual-payment tests must never modify provider links'));
    vi.spyOn(provider, 'verifyWebhook').mockRejectedValue(new Error('set per event'));
    notifyAdmins = vi.spyOn(app.get(NotificationsService), 'notifyAdmins');
    const codes = await captureOtpCodes(app);

    adminToken = unwrap<{ accessToken: string }>(
      (
        await http()
          .post('/api/auth/bootstrap-admin')
          .send({
            fullName: 'Owner',
            email: 'value-owner@etra.test',
            password: 'OwnerPass123',
            token: BOOTSTRAP_TOKEN,
          })
          .expect(201)
      ).body,
    ).accessToken;
    financeToken = await registerAndVerify(http, codes, {
      fullName: 'Accountant',
      email: 'value-finance@etra.test',
      password: 'FinancePass123',
    });
    await prisma.user.update({
      where: { email: 'value-finance@etra.test' },
      data: { role: 'FINANCE' },
    });
    courseId = (
      await prisma.course.create({
        data: {
          title: 'Value camp',
          slug: `value-${randomUUID()}`,
          price: 330,
          isFree: false,
          status: 'PUBLISHED',
          deliveryMode: 'RECORDED',
        },
      })
    ).id;
  }, 180_000);

  beforeEach(() => {
    inspect.mockReset().mockResolvedValue({ status: 'INACTIVE', validUntil: null, amountCollected: 0 });
    notifyAdmins.mockClear();
  });

  afterAll(async () => {
    await app?.close();
    vi.restoreAllMocks();
  });

  const student = () =>
    prisma.user.create({
      data: { email: `${randomUUID()}@etra.test`, fullName: 'Student', status: 'ACTIVE' },
    });
  const record = (token: string, body: Record<string, unknown>) =>
    http()
      .post('/api/payments/admin/manual')
      .set({ Authorization: `Bearer ${token}` })
      .send({ courseId, transferredAt: '2026-10-01', ...body });
  const access = (studentId: string) =>
    prisma.enrollment.count({ where: { studentId, courseId, status: 'ACTIVE' } });
  const reload = (id: string) => prisma.payment.findUniqueOrThrow({ where: { id } });
  const checkout = async (studentId: string) =>
    (await payments.createCoursePayment(studentId, { courseId } as never)).payment;
  const expire = (payment: Payment) => prisma.payment.update({
    where: { id: payment.id },
    data: { checkoutExpiresAt: new Date(Date.now() - 60_000) },
  });
  const webhook = async (payment: Payment, status: 'paid' | 'failed', eventId = randomUUID()) => {
    vi.mocked(provider.verifyWebhook).mockResolvedValueOnce({
      providerPaymentId: eventId,
      providerLinkId: payment.moyasarPaymentId ?? undefined,
      metadata: { paymentId: payment.id },
      amount: Number(payment.amount),
      currency: 'SAR',
      status,
    } as VerifiedWebhook);
    await http().post('/api/payments/webhook').send({ eventId }).expect(200);
  };
  const expectRecordedOverlap = async (
    studentId: string,
    reference: string,
    onlineIds: string[],
    amount = 342.75,
  ) => {
    const note = 'اعتماد إداري بعد مراجعة الحوالة والعمليات الإلكترونية غير المحسومة';
    const previousCount = await prisma.payment.count({ where: { userId: studentId, courseId } });
    await record(financeToken, { studentId, amount, reference, note }).expect(403);
    expect(await prisma.payment.count({ where: { userId: studentId, courseId } })).toBe(previousCount);
    expect(await prisma.manualPaymentAudit.count({ where: { reference } })).toBe(0);
    expect(await access(studentId)).toBe(0);
    await record(adminToken, { studentId, amount, reference, note }).expect(201);
    const payment = await prisma.payment.findUniqueOrThrow({ where: { offlineReference: reference } });
    const audit = await prisma.manualPaymentAudit.findFirstOrThrow({ where: { reference } });
    expect(payment).toMatchObject({ status: 'PAID', provider: 'OFFLINE' });
    expect(Number(payment.amount)).toBe(amount);
    expect(payment.metadata).toMatchObject({ overlapsOnlinePaymentIds: onlineIds });
    expect([Number(audit.amount), Number(audit.expectedAmount), audit.underpayment])
      .toEqual([amount, 330, false]);
    expect(audit.note).toBe(note);
    expect(payment.metadata).toMatchObject({ recordedBy: audit.actorId });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: audit.actorId } })).role).toBe('ADMIN');
    expect(await access(studentId)).toBe(1);
    expect(notifyAdmins).toHaveBeenCalledWith(expect.objectContaining({
      dedupeKey: `payment:${payment.id}:payment-overlap`,
      data: { paymentId: payment.id, duplicateOf: null, overlaps: onlineIds },
    }));
    // Observe the durable alert, not only that a notification method was called.
    expect(await prisma.notification.count({
      where: { dedupeKey: { startsWith: `payment:${payment.id}:payment-overlap:` } },
    })).toBeGreaterThan(0);
    return payment;
  };

  it('⛔ finance cannot open a 330 SAR bootcamp by recording 0.01 SAR', async () => {
    const s = await student();
    await record(financeToken, { studentId: s.id, amount: 0.01, reference: 'VAL-0001' }).expect(403);
    expect(await prisma.payment.count({ where: { offlineReference: 'VAL-0001' } })).toBe(0);
    expect(await access(s.id)).toBe(0);
  });

  it('finance records the full price; the audit keeps the server-calculated expectation', async () => {
    const s = await student();
    await record(financeToken, { studentId: s.id, amount: 330, reference: 'VAL-0002' }).expect(201);
    expect(await access(s.id)).toBe(1);
    const audit = await prisma.manualPaymentAudit.findFirstOrThrow({ where: { reference: 'VAL-0002' } });
    expect([Number(audit.expectedAmount), audit.underpayment]).toEqual([330, false]);
  });

  it('the expected value honours a verified student discount (330 − 20% = 264)', async () => {
    const s = await prisma.user.create({
      data: {
        email: `${randomUUID()}@etra.test`,
        fullName: 'Verified student',
        status: 'ACTIVE',
        studentVerifiedAt: new Date(),
        studentVerifiedUntil: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    await record(financeToken, { studentId: s.id, amount: 263.99, reference: 'VAL-0003' }).expect(403);
    await record(financeToken, { studentId: s.id, amount: 264, reference: 'VAL-0004' }).expect(201);
    expect(await access(s.id)).toBe(1);
  });

  it('⛔ an admin underpayment needs a written reason; with one it is recorded and flagged', async () => {
    const s = await student();
    await record(adminToken, { studentId: s.id, amount: 100, reference: 'VAL-0005', note: 'خصم' }).expect(400);
    await record(adminToken, {
      studentId: s.id,
      amount: 100,
      reference: 'VAL-0006',
      note: 'تسوية متفق عليها مع الجهة الراعية للمعسكر',
    }).expect(201);
    const audit = await prisma.manualPaymentAudit.findFirstOrThrow({ where: { reference: 'VAL-0006' } });
    expect([Number(audit.amount), Number(audit.expectedAmount), audit.underpayment]).toEqual([100, 330, true]);
    expect(await access(s.id)).toBe(1);
  });

  it('two concurrent recordings for one student and bootcamp produce exactly one payment', async () => {
    const s = await student();
    const responses = await Promise.all([
      record(financeToken, { studentId: s.id, amount: 330, reference: 'VAL-0007' }),
      record(financeToken, { studentId: s.id, amount: 330, reference: 'VAL-0008' }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.payment.count({ where: { userId: s.id, courseId, status: 'PAID' } })).toBe(1);
    expect(await prisma.manualPaymentAudit.count({
      where: { reference: { in: ['VAL-0007', 'VAL-0008'] } },
    })).toBe(1);
    expect(await access(s.id)).toBe(1);
  });

  it('⛔ a recording is refused while the student has an open online checkout (no double charge)', async () => {
    const s = await student();
    await prisma.payment.create({
      data: {
        userId: s.id, type: 'ONE_TIME', provider: 'STREAMPAY', amount: 330, courseId,
        checkoutKey: `course:${s.id}:${courseId}`, checkoutExpiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    await record(financeToken, { studentId: s.id, amount: 330, reference: 'VAL-0009' }).expect(409);
    expect(await access(s.id)).toBe(0);
  });

  it('B1: an abandoned expired checkout permits the received transfer and preserves the unresolved overlap', async () => {
    const s = await student();
    const abandoned = await expire(await checkout(s.id));
    await expectRecordedOverlap(s.id, 'B1-ABANDONED', [abandoned.id]);
    const unresolved = await reload(abandoned.id);
    expect([unresolved.status, unresolved.checkoutClosedAt, unresolved.linkDeactivatedAt])
      .toEqual(['PENDING', null, null]);
    expect(inspect).not.toHaveBeenCalled();
  });

  it('B1: a full-price transfer over an expired unresolved checkout requires an admin written reason', async () => {
    const s = await student();
    const online = await expire(await checkout(s.id));
    await record(adminToken, { studentId: s.id, amount: 330, reference: 'B1-NO-REASON' }).expect(400);
    await record(adminToken, {
      studentId: s.id, amount: 330, reference: 'B1-SHORT-REASON', note: '  123456789  ',
    }).expect(400);
    expect(await prisma.payment.count({ where: { userId: s.id, courseId } })).toBe(1);
    expect(await prisma.manualPaymentAudit.count({
      where: { reference: { in: ['B1-NO-REASON', 'B1-SHORT-REASON'] } },
    })).toBe(0);
    expect((await reload(online.id)).status).toBe('PENDING');
    expect(await access(s.id)).toBe(0);
  });

  it('B1: a declined card keeps its payable link blocked until expiry, then records the actual transfer', async () => {
    const s = await student();
    const declined = await checkout(s.id);
    await webhook(declined, 'failed');
    expect((await reload(declined.id)).status).toBe('FAILED');
    await record(financeToken, { studentId: s.id, amount: 330, reference: 'B1-DECLINED-OPEN' })
      .expect(409);
    expect(await prisma.payment.count({ where: { offlineReference: 'B1-DECLINED-OPEN' } })).toBe(0);
    await expire(declined);
    await expectRecordedOverlap(s.id, 'B1-DECLINED-EXPIRED', [declined.id], 330);
    expect((await reload(declined.id)).status).toBe('FAILED');
  });

  it('B1: a provider outage defers reconciliation without preventing an expired-link transfer or hiding uncertainty', async () => {
    const s = await student();
    const uncertain = await expire(await checkout(s.id));
    inspect.mockRejectedValue(new GatewayUnavailableError('simulated StreamPay outage', 503));
    await payments.expireStaleCheckouts(new Date());
    const deferred = await reload(uncertain.id);
    expect(deferred.linkCheckAttempts).toBe(1);
    expect(deferred.linkCheckNextAt).not.toBeNull();
    expect([deferred.linkDeactivatedAt, deferred.checkoutClosedAt, deferred.linkDeactivationError])
      .toEqual([null, null, null]);
    await expectRecordedOverlap(s.id, 'B1-OUTAGE', [uncertain.id]);
    const retained = await reload(uncertain.id);
    expect(retained.linkCheckNextAt).toEqual(deferred.linkCheckNextAt);
    expect(retained.checkoutClosedAt).toBeNull();
  });

  it('B1: legacy and superseded provider links remain visible together when recording received money', async () => {
    const s = await student();
    const legacy = await prisma.payment.create({
      data: {
        userId: s.id, type: 'ONE_TIME', provider: 'STREAMPAY', amount: 330, courseId,
        moyasarPaymentId: `legacy-${randomUUID()}`,
        createdAt: new Date(Date.now() - 30 * 86_400_000),
      },
    });
    const superseded = await prisma.payment.create({
      data: {
        userId: s.id, type: 'ONE_TIME', provider: 'STREAMPAY', status: 'FAILED', amount: 330, courseId,
        moyasarPaymentId: `superseded-${randomUUID()}`,
        checkoutExpiresAt: new Date(Date.now() + 3_600_000),
        checkoutSupersededAt: new Date(),
      },
    });
    await expectRecordedOverlap(s.id, 'B1-LEGACY-SUPERSEDED', [legacy.id, superseded.id]);
    expect((await reload(legacy.id)).checkoutExpiresAt).toBeNull();
    expect((await reload(superseded.id)).checkoutClosedAt).toBeNull();
  });

  it('B1: a lost provider creation response still requires admin approval without a returned link identifier', async () => {
    const s = await student();
    vi.mocked(provider.createPayment).mockRejectedValueOnce(new Error('timeout after gateway received request'));
    await expect(checkout(s.id)).rejects.toThrow();
    const uncertain = await prisma.payment.findFirstOrThrow({ where: { userId: s.id, courseId } });
    expect([uncertain.status, uncertain.moyasarPaymentId]).toEqual(['FAILED', null]);
    await expire(uncertain);
    await expectRecordedOverlap(s.id, 'B1-CREATE-UNCERTAIN', [uncertain.id]);
    expect((await reload(uncertain.id)).checkoutClosedAt).toBeNull();
  });

  it('B1: late electronic settlement after a transfer keeps both received amounts, flags the duplicate and grants access once', async () => {
    const s = await student();
    const electronic = await expire(await checkout(s.id));
    const manual = await expectRecordedOverlap(s.id, 'B1-LATE-ELECTRONIC', [electronic.id]);
    const eventId = randomUUID();
    await webhook(electronic, 'paid', eventId);
    await webhook(electronic, 'paid', eventId);
    const late = await reload(electronic.id);
    expect(late.status).toBe('PAID');
    expect(late.metadata).toMatchObject({ duplicateOfPaymentId: manual.id });
    expect([Number(late.amount), Number((await reload(manual.id)).amount)]).toEqual([330, 342.75]);
    expect(await prisma.payment.count({ where: { userId: s.id, courseId, status: 'PAID' } })).toBe(2);
    expect(await access(s.id)).toBe(1);
    expect(await prisma.manualPaymentAudit.count({ where: { reference: 'B1-LATE-ELECTRONIC' } })).toBe(1);
    expect(await prisma.paymentRefundAudit.count({ where: { paymentId: { in: [late.id, manual.id] } } })).toBe(0);
    expect(notifyAdmins).toHaveBeenCalledWith(expect.objectContaining({
      dedupeKey: `payment:${late.id}:payment-overlap`,
      data: { paymentId: late.id, duplicateOf: manual.id, overlaps: [] },
    }));
    // The duplicated webhook must not create a second alert for any admin.
    const alerts = await prisma.notification.findMany({
      where: { dedupeKey: { startsWith: `payment:${late.id}:payment-overlap:` } },
      select: { userId: true },
    });
    expect(alerts.length).toBeGreaterThan(0);
    expect(new Set(alerts.map((alert) => alert.userId)).size).toBe(alerts.length);
  });
});
