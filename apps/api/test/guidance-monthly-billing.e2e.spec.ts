import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { activateInitialMonthlyInTx } from '../src/modules/guidance/billing/guidance-billing.service';
import { occupyingTrackEnrollments } from '../src/modules/guidance/packages/track-capacity';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema, signWebhook, unwrap } from './e2e-setup';
import { auth, paidEnrollment, publishTrack, seededAccount, setGuidanceEnabled, stubStreamPay } from './guidance-e2e-helpers';

const suite = hasTestDatabase ? describe : describe.skip;
const DAY = 86_400_000;

/** Real PostgreSQL + signed mocked gateway events. No real external charges or messages. */
suite('monthly guidance billing: periods independent of progress (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin: { token: string; id: string };
  let mentorId: string;
  let trackId: string;
  let versionId: string;
  let packageId: string;
  let unconfiguredPackageId: string;
  let index = 0;

  async function makePackage(policy: string | null) {
    const pkg = unwrap<{ id: string }>((await auth(http().post('/api/guidance/admin/packages'), admin.token)
      .send({ slug: `monthly-${index++}`, name: 'باقة شهرية محلية للاختبار', tier: 'BASIC' }).expect(201)).body);
    const draft = unwrap<{ id: string }>((await auth(http().post(`/api/guidance/admin/packages/${pkg.id}/versions`), admin.token).expect(201)).body);
    await auth(http().put(`/api/guidance/admin/package-versions/${draft.id}`), admin.token).send({ price: 123,
      durationWeeks: 4, billingModel: 'MONTHLY', perTrackPrices: [], perTrackOffers: [{ trackId, price: 145, entitlements: [{ key: 'mentor.sessions.total', value: 3 }, { key: 'mentor.session_minutes', value: 45 }] }], creditRolloverPolicy: policy,
      summary: 'عرض شهري مصطنع للتحقق المحلي فقط', outcome: 'تحقق الفترة دون اعتماد محتوى تجاري',
      entitlements: [{ key: 'mentor.sessions.total', value: 2 }, { key: 'mentor.session_minutes', value: 30 }] }).expect(200);
    await auth(http().post(`/api/guidance/admin/package-versions/${draft.id}/publish`), admin.token).expect(200);
    return pkg.id;
  }

  async function learner(pkg = packageId) {
    const s = await seededAccount(app, prisma, `monthly-student-${index++}@local.test`, 'STUDENT');
    const e = await paidEnrollment(http, prisma, s.token, pkg, trackId);
    await prisma.guidanceMentorAssignment.create({ data: { enrollmentId: e.enrollmentId, mentorId, assignedById: admin.id, reason: 'Synthetic local billing fixture' } });
    return { ...s, ...e };
  }

  async function expire(e: { enrollmentId: string }) {
    const start = new Date(Date.now() - 35 * DAY);
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM guidance_enrollments WHERE id = ${e.enrollmentId}::uuid FOR UPDATE`;
      await activateInitialMonthlyInTx(tx, e.enrollmentId, start);
      await tx.guidanceEnrollment.update({ where: { id: e.enrollmentId }, data: { status: 'EXPIRED' } });
    });
  }

  async function webhook(paymentId: string, event = 'PAYMENT_SUCCEEDED') {
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const body = JSON.stringify({ event_type: event, data: { payment: { id: p.moyasarPaymentId, amount: Number(p.amount) }, currency: 'SAR', metadata: { paymentId } } });
    return http().post('/api/payments/webhook').set('x-webhook-signature', signWebhook(body)).set('Content-Type', 'application/json').send(body);
  }

  beforeAll(async () => {
    applyTestEnv(); resetTestSchema(); stubStreamPay('monthly');
    ({ app, prisma } = await createTestApp()); http = () => request(app.getHttpServer());
    admin = await seededAccount(app, prisma, 'monthly-admin@local.test', 'ADMIN');
    await setGuidanceEnabled(http, admin.token, true);
    ({ trackId, versionId } = await publishTrack(http, admin.token, 'monthly-track', ['monthly-a', 'monthly-b']));
    await prisma.guidanceTrack.update({ where: { id: trackId }, data: { launchState: 'OPEN' } });
    const m = await seededAccount(app, prisma, 'monthly-mentor@local.test', 'MENTOR');
    const mentor = await prisma.guidanceMentor.create({ data: { userId: m.id, createdById: admin.id, families: ['PROGRAMMING'], maxActive: 60,
      tracks: { create: { trackId, maxActive: 60 } } } }); mentorId = mentor.id;
    packageId = await makePackage('EXPIRE_UNUSED'); unconfiguredPackageId = await makePackage(null);
  }, 300_000);
  afterAll(async () => { await app?.close(); vi.unstubAllGlobals(); });

  it('freezes exact track price and leaves initial paid cycle unstarted until plan activation', async () => {
    const e = await learner();
    const row = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: e.enrollmentId }, include: { subscription: { include: { periods: true } } } });
    expect(Number(row.price)).toBe(145); expect(Number(row.subscription!.price)).toBe(145);
    expect(row.entitlementSnapshot).toEqual([{ key: 'mentor.sessions.total', value: 3 }, { key: 'mentor.session_minutes', value: 45 }]);
    expect(row.startsAt).toBeNull(); expect(row.endsAt).toBeNull(); expect(row.subscription!.periods).toHaveLength(1);
    expect(row.subscription!.periods[0]).toMatchObject({ purpose: 'INITIAL', status: 'PENDING', startsAt: null, endsAt: null });
    expect(row.subscription!.periods[0]!.paidAt).not.toBeNull();
  });

  it('concurrent renewal opens one payment; duplicate signed settlement grants once and keeps plan/progress IDs', async () => {
    const e = await learner(); await expire(e);
    const milestone = await prisma.guidanceMilestone.findFirstOrThrow({ where: { versionId } });
    const plan = await prisma.guidancePlan.create({ data: { enrollmentId: e.enrollmentId, version: 1, startLevelKey: 'L1', createdById: admin.id, summary: 'خطة تعلم مصطنعة مستقلة عن الفاتورة' } });
    const progress = await prisma.guidanceMilestoneProgress.create({ data: { enrollmentId: e.enrollmentId, milestoneId: milestone.id, position: 1, status: 'IN_PROGRESS', attemptsUsed: 1 } });
    const old = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: e.enrollmentId } });
    const requests = await Promise.all([0, 1].map(() => auth(http().post(`/api/guidance/enrollments/${e.enrollmentId}/renewals`), e.token).send({ checkoutKey: randomUUID() })));
    for (const response of requests) expect([201, 409]).toContain(response.status);
    expect(requests.some(response => response.status === 201)).toBe(true);
    const opened = unwrap<{ paymentId: string }>(requests.find(r => r.status === 201)!.body);
    expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: e.enrollmentId } })).endsAt).toEqual(old.endsAt);
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: e.enrollmentId, reason: 'monthly renewal' } })).toBe(0);
    await webhook(opened.paymentId).then(r => expect(r.status).toBe(200));
    await Promise.all([webhook(opened.paymentId), webhook(opened.paymentId)]);
    await webhook(opened.paymentId).then(r => expect(r.status).toBe(200));
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: e.enrollmentId, reason: 'monthly renewal', type: 'GRANT' } })).toBe(1);
    const renewed = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: e.enrollmentId }, include: { plans: true, progress: true } });
    expect(renewed.status).toBe('ACTIVE'); expect(renewed.endsAt!.getTime()).toBeGreaterThan(Date.now());
    expect(renewed.plans[0]!.id).toBe(plan.id); expect(renewed.progress[0]).toMatchObject({ id: progress.id, attemptsUsed: 1, status: 'IN_PROGRESS' });
    expect(await prisma.guidanceEnrollment.count({ where: { userId: e.id, trackId } })).toBe(1);
    const balance = await prisma.guidanceEntitlementBalance.findUniqueOrThrow({ where: { enrollmentId_key: { enrollmentId: e.enrollmentId, key: 'mentor.sessions.total' } } });
    expect(balance.granted - balance.reserved - balance.consumed).toBe(3);
    expect(await prisma.guidanceBillingPeriod.count({ where: { enrollmentId: e.enrollmentId, purpose: 'RENEWAL', status: 'ACTIVE' } })).toBe(1);
  });

  it('expires abandoned renewal holds, allows a new checkout and records a late payment without extending rights', async () => {
    const e = await learner(); await expire(e);
    const open = async () => unwrap<{ paymentId: string }>((await auth(http().post(`/api/guidance/enrollments/${e.enrollmentId}/renewals`), e.token).send({ checkoutKey: randomUUID() }).expect(201)).body);
    const first = await open();
    const period = await prisma.guidanceBillingPeriod.findUniqueOrThrow({ where: { paymentId: first.paymentId } });
    expect(period.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now());
    const resumed = await open(); expect(resumed.paymentId).toBe(first.paymentId);
    await prisma.guidanceBillingPeriod.update({ where: { id: period.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    const next = await open(); expect(next.paymentId).not.toBe(first.paymentId);
    const before = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: e.enrollmentId } });
    await webhook(first.paymentId).then(response => expect(response.status).toBe(200));
    expect((await prisma.guidanceEnrollmentPayment.findUniqueOrThrow({ where: { paymentId: first.paymentId } })).status).toBe('PAID');
    expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: e.enrollmentId } })).endsAt).toEqual(before.endsAt);
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: e.enrollmentId, reason: 'monthly renewal' } })).toBe(0);
    expect(await prisma.guidanceAudit.count({ where: { entityId: period.id, action: 'subscription.renewal.late_payment_review' } })).toBe(1);
    await webhook(next.paymentId).then(response => expect(response.status).toBe(200));
    expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: e.enrollmentId } })).status).toBe('ACTIVE');
  });

  it('persists a checkout URL without overwriting concurrently verified payment metadata', async () => {
    const e = await learner(); await expire(e);
    const payments = app.get(PaymentsService);
    const create = payments.createProductPayment.bind(payments);
    const spy = vi.spyOn(payments, 'createProductPayment').mockImplementation(async (...args) => {
      const result = await create(...args);
      await prisma.$executeRaw`UPDATE payments SET metadata = COALESCE(metadata, '{}'::jsonb) || '{"verifiedProviderPaymentId":"verified-concurrent-fixture"}'::jsonb WHERE id = ${result.payment.id}::uuid`;
      return result;
    });
    try {
      const opened = unwrap<{ paymentId: string }>((await auth(http().post(`/api/guidance/enrollments/${e.enrollmentId}/renewals`), e.token).send({ checkoutKey: randomUUID() }).expect(201)).body);
      const payment = await prisma.payment.findUniqueOrThrow({ where: { id: opened.paymentId } });
      expect(payment.metadata).toMatchObject({ verifiedProviderPaymentId: 'verified-concurrent-fixture', guidanceRenewalCheckoutUrl: expect.stringContaining('https://streampay.test/') });
    } finally { spy.mockRestore(); }
  });

  it('refuses automatic renewal and renewal while frozen without starting another payment', async () => {
    const e = await learner(); await expire(e);
    const before = await prisma.payment.count();
    await auth(http().post(`/api/guidance/enrollments/${e.enrollmentId}/renewals`), e.token).send({ checkoutKey: randomUUID(), renewalMode: 'AUTOMATIC' }).expect(400);
    await prisma.guidanceEnrollment.update({ where: { id: e.enrollmentId }, data: { status: 'PAUSED' } });
    await prisma.guidanceSubscription.update({ where: { enrollmentId: e.enrollmentId }, data: { status: 'FROZEN' } });
    await auth(http().post(`/api/guidance/enrollments/${e.enrollmentId}/renewals`), e.token).send({ checkoutKey: randomUUID() }).expect(409);
    expect(await prisma.payment.count()).toBe(before);
  });

  it('does not infer an unused-credit rollover policy', async () => {
    const e = await learner(unconfiguredPackageId); await expire(e);
    await auth(http().post(`/api/guidance/enrollments/${e.enrollmentId}/renewals`), e.token).send({ checkoutKey: randomUUID() }).expect(409);
    expect(await prisma.guidanceBillingPeriod.count({ where: { enrollmentId: e.enrollmentId, purpose: 'RENEWAL' } })).toBe(0);
  });

  it('failed payment never extends the term and opens no extra credit', async () => {
    const e = await learner(); await expire(e);
    const before = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: e.enrollmentId } });
    const res = await auth(http().post(`/api/guidance/enrollments/${e.enrollmentId}/renewals`), e.token).send({ checkoutKey: randomUUID() }).expect(201);
    const paymentId = unwrap<{ paymentId: string }>(res.body).paymentId;
    await webhook(paymentId, 'PAYMENT_FAILED').then(r => expect(r.status).toBe(200));
    expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: e.enrollmentId } })).endsAt).toEqual(before.endsAt);
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: e.enrollmentId, reason: 'monthly renewal' } })).toBe(0);
  });

  it('a renewal hold reserves the final track seat against concurrent grants and initial checkouts', async () => {
    const e = await learner(); await expire(e);
    const used = await prisma.guidanceEnrollment.count({ where: { trackId, ...occupyingTrackEnrollments(new Date()) } });
    await prisma.guidanceTrack.update({ where: { id: trackId }, data: { enrollmentCapacity: used + 1 } });
    try {
      const opened = unwrap<{ paymentId: string }>((await auth(http().post(`/api/guidance/enrollments/${e.enrollmentId}/renewals`), e.token).send({ checkoutKey: randomUUID() }).expect(201)).body);
      const newcomer = await seededAccount(app, prisma, `monthly-capacity-${index++}@local.test`, 'STUDENT');
      const grantStudent = await seededAccount(app, prisma, `monthly-grant-${index++}@local.test`, 'STUDENT');
      const version = await prisma.guidancePackageVersion.findFirstOrThrow({ where: { packageId, status: 'PUBLISHED' } });
      const responses = await Promise.all([
        auth(http().post('/api/guidance/enrollments/checkout'), newcomer.token).send({ packageId, trackId, checkoutKey: randomUUID() }),
        auth(http().post('/api/guidance/admin/access-grants'), admin.token).send({ userId: grantStudent.id, trackId, packageVersionId: version.id,
          startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + DAY).toISOString(), requestKey: randomUUID(), reason: 'اختبار حجز آخر مقعد مع تجديد معلق' }),
      ]);
      expect(responses.map(r => r.status)).toEqual([409, 409]);
      expect(await prisma.guidanceEnrollment.count({ where: { userId: { in: [newcomer.id, grantStudent.id] }, trackId } })).toBe(0);
      const plans = unwrap<{ tracks: { id: string; seats: string }[] }>((await http().get('/api/guidance/plans').expect(200)).body);
      expect(plans.tracks.find(t => t.id === trackId)?.seats).toBe('FULL');
      await webhook(opened.paymentId).then(response => expect(response.status).toBe(200));
      expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: e.enrollmentId } })).status).toBe('ACTIVE');
    } finally {
      await prisma.guidanceTrack.update({ where: { id: trackId }, data: { enrollmentCapacity: null } });
    }
  });

  it('billing metadata is private to its owner and expiry closes content at exactly 72h', async () => {
    const e = await learner(); await expire(e);
    const outsider = await seededAccount(app, prisma, 'monthly-outsider@local.test', 'STUDENT');
    await auth(http().get(`/api/guidance/enrollments/${e.enrollmentId}/billing`), outsider.token).expect(404);
    const at = new Date(Date.now() - DAY);
    await prisma.guidanceEnrollment.update({ where: { id: e.enrollmentId }, data: { endsAt: at } });
    const grace = unwrap<{ access: { state: string; services: boolean; content: boolean } }>((await auth(http().get(`/api/guidance/enrollments/${e.enrollmentId}/billing`), e.token).expect(200)).body);
    expect(grace.access).toMatchObject({ state: 'GRACE', services: false, content: true });
    await prisma.guidanceEnrollment.update({ where: { id: e.enrollmentId }, data: { endsAt: new Date(Date.now() - 3 * DAY - 1000) } });
    const locked = unwrap<typeof grace>((await auth(http().get(`/api/guidance/enrollments/${e.enrollmentId}/billing`), e.token).expect(200)).body);
    expect(locked.access).toMatchObject({ state: 'LOCKED', services: false, content: false });
  });
});

