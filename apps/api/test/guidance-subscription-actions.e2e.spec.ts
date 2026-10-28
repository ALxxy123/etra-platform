import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema, unwrap } from './e2e-setup';
import { auth, seededAccount, setGuidanceEnabled } from './guidance-e2e-helpers';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { GuidanceSubscriptionActionsService } from '../src/modules/guidance/subscription-actions/subscription-actions.service';
import { GuidanceSessionsPrismaRepository } from '../src/modules/guidance/sessions/sessions.prisma.repository';
import { GUIDANCE_SESSIONS_REPOSITORY } from '../src/modules/guidance/sessions/sessions.repository';
import { GUIDANCE_INTRO_REPOSITORY } from '../src/modules/guidance/intro/intro.repository';
import { GuidanceIntroPrismaRepository } from '../src/modules/guidance/intro/intro.prisma.repository';
import { GuidanceEntitlementLedger } from '../src/modules/guidance/packages/entitlement-ledger.service';
import { assertGuidanceRefundAuthorization } from '../src/modules/guidance/subscription-actions/guidance-refund-authorization';
import { GuidanceAccessService } from '../src/modules/guidance/core/guidance-access.service';
import { PaymentsService } from '../src/modules/payments/payments.service';

const describeE2E = hasTestDatabase ? describe : describe.skip;
const DAY = 86_400_000;

/** Real PostgreSQL and transactions. Synthetic paid records below are explicit test
 * fixtures, not provider execution or evidence of a real refund. No external calls. */
describeE2E('Guidance freeze/refund/calendar consistency (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin: { id: string; token: string };
  let mentor: { id: string; token: string; guidanceId: string };
  let trackId: string;
  let versionId: string;
  let packageId: string;
  let packageVersionId: string;
  let serial = 0;
  const actions = () => app.get(GuidanceSubscriptionActionsService);
  const sessions = () => app.get<GuidanceSessionsPrismaRepository>(GUIDANCE_SESSIONS_REPOSITORY);
  const ledger = () => app.get(GuidanceEntitlementLedger);

  async function fixture() {
    const student = await seededAccount(app, prisma, `actions-${++serial}@fixture.test`, 'STUDENT');
    const now = new Date();
    const endsAt = new Date(now.getTime() + 15 * DAY);
    const snapshot = [{ key: 'mentor.sessions.total', value: 4 }, { key: 'mentor.session_minutes', value: 30 }];
    const enrollment = await prisma.guidanceEnrollment.create({ data: { userId: student.id, trackId, trackVersionId: versionId, packageId, packageVersionId, status: 'ACTIVE', entitlementSnapshot: snapshot, accessOrigin: 'PURCHASE', startsAt: now, endsAt, paidAt: now, price: 100 } });
    const payment = await prisma.payment.create({ data: { userId: student.id, type: 'ONE_TIME', status: 'PAID', provider: 'MOCK', amount: 100, paidAt: now, metadata: { product: 'guidance_package', syntheticTestFixture: true } } });
    await prisma.guidanceEnrollmentPayment.create({ data: { enrollmentId: enrollment.id, paymentId: payment.id, purpose: 'PURCHASE', amount: 100, status: 'PAID', idempotencyKey: randomUUID() } });
    await prisma.guidanceMentorAssignment.create({ data: { enrollmentId: enrollment.id, mentorId: mentor.guidanceId, assignedById: admin.id, reason: 'تعيين اصطناعي لاختبار اتساق الطلبات' } });
    await prisma.$transaction((tx) => ledger().grantInTx(tx, { enrollmentId: enrollment.id, key: 'mentor.sessions.total', quantity: 4, idempotencyKey: randomUUID(), reason: 'synthetic fixture' }));
    const subscription = await prisma.guidanceSubscription.create({ data: { enrollmentId: enrollment.id, packageVersionId, billingAnchorDay: now.getUTCDate(), entitlementSnapshot: snapshot, price: 100, startsAt: now, endsAt, graceEndsAt: new Date(endsAt.getTime() + 3 * DAY) } });
    const period = await prisma.guidanceBillingPeriod.create({ data: { enrollmentId: enrollment.id, subscriptionId: subscription.id, paymentId: payment.id, sequence: 1, purpose: 'INITIAL', startsAt: now, endsAt, status: 'ACTIVE', price: 100, entitlementSnapshot: snapshot, packageVersionId, idempotencyKey: randomUUID(), paidAt: now } });
    await prisma.guidanceSubscription.update({ where: { id: subscription.id }, data: { currentPeriodId: period.id } });
    await prisma.guidanceEnrollmentPayment.update({ where: { paymentId: payment.id }, data: { billingPeriodId: period.id } });
    return { student, enrollment, payment, subscription, period, now };
  }

  async function booked(f: Awaited<ReturnType<typeof fixture>>, startAt: Date) {
    const endAt = new Date(startAt.getTime() + 30 * 60_000);
    const slot = await prisma.guidanceMentorSlot.create({ data: { mentorId: mentor.guidanceId, createdById: mentor.id, startAt, endAt, minutes: 30, meetingUrl: 'https://meet.fixture.test/private' } });
    const reservation = await prisma.$transaction((tx) => ledger().reserveInTx(tx, { enrollmentId: f.enrollment.id, key: 'mentor.sessions.total', quantity: 1, idempotencyKey: randomUUID(), reason: 'synthetic booking' }));
    return prisma.guidanceSession.create({ data: { enrollmentId: f.enrollment.id, mentorId: mentor.guidanceId, slotId: slot.id, purpose: 'FOLLOW_UP', startAt, endAt, agenda: 'جلسة اختبار معزولة', reservationId: reservation.entryId } });
  }

  beforeAll(async () => {
    applyTestEnv(); resetTestSchema();
    vi.stubGlobal('fetch', async () => { throw new Error('External network is disabled in subscription action tests'); });
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    admin = await seededAccount(app, prisma, 'actions-admin@fixture.test', 'ADMIN');
    await setGuidanceEnabled(http, admin.token, true);
    const mentorAccount = await seededAccount(app, prisma, 'actions-mentor@fixture.test', 'MENTOR');
    const mentorRow = await prisma.guidanceMentor.create({ data: { userId: mentorAccount.id, families: ['PROGRAMMING'], maxActive: 60, createdById: admin.id } });
    mentor = { ...mentorAccount, guidanceId: mentorRow.id };
    const track = await prisma.guidanceTrack.create({ data: { slug: 'actions-test-only', title: 'محتوى اصطناعي للاختبارات فقط', family: 'PROGRAMMING', launchState: 'OPEN' } });
    trackId = track.id;
    const version = await prisma.guidanceTrackVersion.create({ data: { trackId, version: 1, status: 'PUBLISHED', createdById: admin.id, publishedAt: new Date() } });
    versionId = version.id;
    const pkg = await prisma.guidancePackage.create({ data: { slug: 'actions-basic-test-only', name: 'باقة اختبار اصطناعية', tier: 'BASIC' } });
    packageId = pkg.id;
    const pkgVersion = await prisma.guidancePackageVersion.create({ data: { packageId, version: 1, status: 'PUBLISHED', publishedAt: new Date(), publishedById: admin.id, price: 100, durationWeeks: 4, billingModel: 'MONTHLY', summary: 'اختبار فقط', outcome: 'اختبار فقط', entitlements: [{ key: 'mentor.sessions.total', value: 4 }], createdById: admin.id } });
    packageVersionId = pkgVersion.id;
    await prisma.guidanceMentorTrack.create({ data: { mentorId: mentor.guidanceId, trackId } });
  }, 300_000);
  afterAll(async () => { await app?.close(); vi.unstubAllGlobals(); });

  it('HTTP enforces enrollment ownership and admin decision privileges', async () => {
    const f = await fixture(); const stranger = await fixture();
    await auth(http().get(`/api/guidance/enrollments/${f.enrollment.id}/subscription-requests`), stranger.student.token).expect(404);
    const created = await auth(http().post(`/api/guidance/enrollments/${f.enrollment.id}/subscription-requests`), f.student.token).send({ kind: 'FREEZE', reason: 'تعارض مؤقت مع موعد العمل', requestKey: randomUUID() }).expect(201);
    const id = unwrap<{ id: string }>(created.body).id;
    const denied = await auth(http().post(`/api/guidance/admin/subscription-requests/${id}/decision`), f.student.token).send({ decision: 'APPROVE', reason: 'لا يحق للطالب اعتماد الطلب' });
    expect([403, 404]).toContain(denied.status);
  });

  it('duplicate concurrent freeze requests and approvals release credit only once and preserve exact remaining time', async () => {
    const f = await fixture(); const session = await booked(f, new Date(f.now.getTime() + DAY));
    const input = { kind: 'FREEZE' as const, reason: 'سبب موثق للتجميد المؤقت', requestKey: randomUUID() };
    const requests = await Promise.all([actions().request(f.student.id, f.enrollment.id, input, f.now), actions().request(f.student.id, f.enrollment.id, input, f.now)]);
    expect(requests[0]!.id).toBe(requests[1]!.id);
    const freezeAt = new Date(f.now.getTime() + 60_000);
    const approval = { decision: 'APPROVE' as const, reason: 'نسقت الإدارة مع المرشد وقت التجميد' };
    await Promise.all([actions().decide(admin.id, requests[0]!.id, approval, freezeAt), actions().decide(admin.id, requests[0]!.id, approval, freezeAt)]);
    expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: f.enrollment.id } })).status).toBe('PAUSED');
    expect((await prisma.guidanceSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('CANCELLED_BY_STAFF');
    expect(await prisma.guidanceCreditLedger.count({ where: { reservationId: session.reservationId, type: 'RELEASE' } })).toBe(1);
    const resumeAt = new Date(freezeAt.getTime() + 5 * DAY);
    await Promise.all([actions().resume(admin.id, requests[0]!.id, 'استئناف متفق عليه مع المرشد', resumeAt), actions().resume(admin.id, requests[0]!.id, 'استئناف مكرر', resumeAt)]);
    const resumed = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: f.enrollment.id } });
    expect(resumed.status).toBe('ACTIVE');
    expect(resumed.endsAt?.getTime()).toBe(f.enrollment.endsAt!.getTime() + 5 * DAY);
    expect((await prisma.guidanceBillingPeriod.findUniqueOrThrow({ where: { id: f.period.id } })).endsAt).toEqual(resumed.endsAt);
    expect(await prisma.guidanceAudit.count({ where: { entityId: requests[0]!.id, action: 'subscription.resume' } })).toBe(1);
  });

  it('a rejected freeze leaves dates, service and credits untouched', async () => {
    const f = await fixture();
    const r = await actions().request(f.student.id, f.enrollment.id, { kind: 'FREEZE', reason: 'طلب قد يحتاج تنسيقاً آخر', requestKey: randomUUID() });
    await actions().decide(admin.id, r.id, { decision: 'REJECT', reason: 'نحتاج موعداً بديلاً بالتنسيق مع الطالب' });
    const unchanged = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: f.enrollment.id } });
    expect(unchanged.status).toBe('ACTIVE'); expect(unchanged.endsAt).toEqual(f.enrollment.endsAt);
  });

  it('free intro does not block refund, and approval is not provider success', async () => {
    const f = await fixture();
    const introStart = new Date(f.now.getTime() - DAY);
    const slot = await prisma.guidanceIntroSlot.create({ data: { hostId: mentor.id, createdById: admin.id, startAt: introStart, endAt: new Date(introStart.getTime() + 15 * 60_000), meetingUrl: 'https://meet.fixture.test/intro' } });
    await prisma.guidanceIntroBooking.create({ data: { slotId: slot.id, userId: f.student.id, status: 'COMPLETED', reason: 'تعريف مجاني فقط', outcome: 'INTERESTED', markedById: mentor.id, markedAt: f.now } });
    await expect(assertGuidanceRefundAuthorization(prisma, f.payment)).rejects.toThrow();
    const r = await actions().request(f.student.id, f.enrollment.id, { kind: 'REFUND', reason: 'طلب استرداد أولي داخل النافذة', requestKey: randomUUID() });
    const approved = await actions().decide(admin.id, r.id, { decision: 'APPROVE', reason: 'تحققنا من عدم استخدام جلسة مدفوعة' });
    expect(approved.providerRefundConfirmed).toBe(false);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: f.payment.id } })).status).toBe('PAID');
    expect(await assertGuidanceRefundAuthorization(prisma, f.payment)).toMatchObject({ outsideWindow: false });
    await expect(actions().resume(admin.id, r.id, 'لا يعامل الاسترداد كتجميد')).rejects.toThrow();
  });

  it('the exact 72-hour window and used paid sessions are enforced in SQL-backed requests', async () => {
    const f = await fixture();
    await expect(actions().request(f.student.id, f.enrollment.id, { kind: 'REFUND', reason: 'طلب عند الحد النهائي للمهلة', requestKey: randomUUID() }, new Date(f.now.getTime() + 3 * DAY))).rejects.toThrow('ثلاثة أيام');
    const session = await booked(f, new Date(f.now.getTime() - 60_000));
    const outcome = await sessions().recordOutcome({ mentorUserId: mentor.id, sessionId: session.id, now: f.now, graceMinutes: 0, outcome: { outcome: 'COMPLETED', summary: 'ملخص جلسة مدفوعة مكتملة', nextSteps: 'مهمة العمل التالية للطالب' } });
    expect(outcome.ok).toBe(true);
    await expect(actions().request(f.student.id, f.enrollment.id, { kind: 'REFUND', reason: 'طلب بعد استخدام جلسة مدفوعة', requestKey: randomUUID() }, f.now)).rejects.toThrow('استُخدمت');
  });

  it('concurrent finance retries send one refund and keep money pending until a real provider observation confirms it', async () => {
    const f = await fixture(); const providerPaymentId = `pay_actions_${randomUUID()}`;
    await prisma.payment.update({ where: { id: f.payment.id }, data: { provider: 'STREAMPAY', moyasarPaymentId: `link_actions_${randomUUID()}`, metadata: { product: 'guidance_package', verifiedProviderPaymentId: providerPaymentId, syntheticTestFixture: true } } });
    const r = await actions().request(f.student.id, f.enrollment.id, { kind: 'REFUND', reason: 'طلب استرداد للتحقق من التأكيد الفعلي', requestKey: randomUUID() });
    await actions().decide(admin.id, r.id, { decision: 'APPROVE', reason: 'تأكيد الأهلية دون افتراض نجاح البوابة' });
    let sends = 0; let confirmed = false;
    vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url instanceof Request ? url.url : url);
      if (target.endsWith(`/payments/${providerPaymentId}/refund`) && init?.method === 'POST') { sends++; return Response.json({ status: 'success' }); }
      if (target.endsWith(`/payments/${providerPaymentId}`) && init?.method === 'GET') return Response.json({ id: providerPaymentId, current_status: confirmed ? 'REFUNDED' : 'PROCESSING', amount: 100, amount_refunded: confirmed ? 100 : 0 });
      throw new Error(`Unexpected test provider request: ${target}`);
    });
    try {
      const responses = await Promise.all([1, 2].map(() => auth(http().post(`/api/payments/admin/${f.payment.id}/refund`), admin.token).send({ reason: 'REQUESTED_BY_CUSTOMER' })));
      for (const response of responses) expect([201, 503]).toContain(response.status);
      expect(responses.some(response => response.status === 201)).toBe(true);
      for (const response of responses.filter(response => response.status === 201)) expect(unwrap<{ status: string }>(response.body).status).toBe('REFUND_PENDING');
      const retry = await auth(http().post(`/api/payments/admin/${f.payment.id}/refund`), admin.token).send({ reason: 'REQUESTED_BY_CUSTOMER' }).expect(201);
      expect(unwrap<{ status: string }>(retry.body).status).toBe('REFUND_PENDING');
      expect(sends).toBe(1);
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: f.payment.id } })).status).toBe('PAID');
      expect((await actions().mine(f.student.id, f.enrollment.id))[0]).toMatchObject({ status: 'PROCESSING', providerRefundConfirmed: false });
      await app.get(PaymentsService).syncPendingGatewayRefunds();
      const pending = await prisma.payment.findUniqueOrThrow({ where: { id: f.payment.id } });
      expect(pending.status).toBe('PAID'); expect((pending.metadata as Record<string, unknown>).gatewayRefundSyncNeededAt).toBeTruthy();
      confirmed = true;
      await app.get(PaymentsService).syncPendingGatewayRefunds();
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: f.payment.id } })).status).toBe('REFUNDED');
      expect((await actions().mine(f.student.id, f.enrollment.id))[0]).toMatchObject({ status: 'REFUNDED', providerRefundConfirmed: true });
      expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: f.enrollment.id } })).status).toBe('CANCELLED');
      expect((await prisma.guidanceSubscription.findUniqueOrThrow({ where: { id: f.subscription.id } })).status).toBe('CANCELLED');
      expect(sends).toBe(1);
    } finally { vi.stubGlobal('fetch', async () => { throw new Error('External network is disabled in subscription action tests'); }); }
  });

  it('refund approval racing paid-session use cannot approve and consume together', async () => {
    const f = await fixture(); const session = await booked(f, new Date(f.now.getTime() - 60_000));
    const r = await actions().request(f.student.id, f.enrollment.id, { kind: 'REFUND', reason: 'طلب استرداد لاختبار التزامن', requestKey: randomUUID() }, f.now);
    const results = await Promise.allSettled([
      actions().decide(admin.id, r.id, { decision: 'APPROVE', reason: 'مراجعة الأهلية مع قفل الاشتراك' }, f.now),
      sessions().recordOutcome({ mentorUserId: mentor.id, sessionId: session.id, now: f.now, graceMinutes: 0, outcome: { outcome: 'COMPLETED', summary: 'جلسة حقيقية في بيانات اختبار', nextSteps: 'الخطوة التالية بعد الجلسة' } }),
    ]);
    const saved = await prisma.guidanceSubscriptionRequest.findUniqueOrThrow({ where: { id: r.id } });
    const outcome = await prisma.guidanceSession.findUniqueOrThrow({ where: { id: session.id } });
    expect(saved.status === 'APPROVED' && outcome.status === 'COMPLETED').toBe(false);
    expect(results.some((result) => result.status === 'fulfilled')).toBe(true);
    expect(await prisma.guidanceCreditLedger.count({ where: { reservationId: session.reservationId, type: { in: ['RELEASE', 'CONSUME'] } } })).toBe(1);
  });

  it('does not silently inherit the initial refund policy for a monthly renewal', async () => {
    const f = await fixture();
    const payment = await prisma.payment.create({ data: { userId: f.student.id, type: 'ONE_TIME', status: 'PAID', provider: 'MOCK', amount: 100, paidAt: f.now, metadata: { product: 'guidance_package', syntheticTestFixture: true } } });
    await prisma.guidanceEnrollmentPayment.create({ data: { enrollmentId: f.enrollment.id, paymentId: payment.id, purpose: 'RENEWAL', amount: 100, status: 'PAID', idempotencyKey: randomUUID() } });
    await expect(actions().request(f.student.id, f.enrollment.id, { kind: 'REFUND', reason: 'لا توجد سياسة استرداد تجديد معتمدة', requestKey: randomUUID() })).rejects.toThrow('تجديدات');
  });

  it('paid grace is read-only for exactly 72 hours and protected files close afterwards without deleting history', async () => {
    const f = await fixture();
    const expiredAt = new Date(f.now.getTime() - DAY);
    await prisma.guidanceEnrollment.update({ where: { id: f.enrollment.id }, data: { startsAt: new Date(expiredAt.getTime() - 30 * DAY), endsAt: expiredAt, status: 'EXPIRED' } });
    const file = await prisma.guidanceEvidenceFile.create({ data: { enrollmentId: f.enrollment.id, uploadedById: f.student.id, fileName: 'private-test.txt', contentType: 'text/plain', size: 4, sha256: 'a'.repeat(64), data: Buffer.from('test') } });
    await auth(http().get(`/api/guidance/enrollments/${f.enrollment.id}/journey`), f.student.token).expect(200);
    await auth(http().get(`/api/guidance/evidence-files/${file.id}`), f.student.token).expect(200);
    await auth(http().post(`/api/guidance/enrollments/${f.enrollment.id}/sessions`), f.student.token).send({ slotId: randomUUID(), agenda: 'لا جلسات خلال مهلة الاطلاع' }).expect(404);
    await auth(http().post(`/api/guidance/enrollments/${f.enrollment.id}/inquiries`), f.student.token).send({ subject: 'لا رسائل جديدة خلال المهلة', message: 'اختبار منع الخدمة الإرشادية الجديدة' }).expect(404);
    const access = app.get(GuidanceAccessService);
    const actor = { id: f.student.id, role: 'STUDENT' };
    await expect(access.assertEnrollment(actor, f.enrollment.id, false, new Date(expiredAt.getTime() + 3 * DAY - 1))).resolves.toBeUndefined();
    await expect(access.assertEnrollment(actor, f.enrollment.id, false, new Date(expiredAt.getTime() + 3 * DAY))).rejects.toThrow();
    await expect(access.assertEnrollment(actor, f.enrollment.id, true, expiredAt)).rejects.toThrow();
    const oldEnd = new Date(f.now.getTime() - 3 * DAY - 60_000);
    await prisma.guidanceEnrollment.update({ where: { id: f.enrollment.id }, data: { endsAt: oldEnd } });
    await auth(http().get(`/api/guidance/enrollments/${f.enrollment.id}/journey`), f.student.token).expect(404);
    await auth(http().get(`/api/guidance/evidence-files/${file.id}`), f.student.token).expect(404);
    await auth(http().get(`/api/guidance/enrollments/${f.enrollment.id}/subscription-requests`), f.student.token).expect(200);
    expect(await prisma.guidanceEvidenceFile.count({ where: { id: file.id } })).toBe(1);
    expect(await prisma.guidanceEnrollment.count({ where: { id: f.enrollment.id } })).toBe(1);
  });

  it('concurrent bookings in different tracks cannot overlap for the same student', async () => {
    const f = await fixture();
    const secondTrack = await prisma.guidanceTrack.create({ data: { slug: 'actions-second-test-only', title: 'مسار اختبار ثانٍ', family: 'PROGRAMMING', launchState: 'OPEN' } });
    const secondVersion = await prisma.guidanceTrackVersion.create({ data: { trackId: secondTrack.id, version: 1, status: 'PUBLISHED', createdById: admin.id } });
    const enrollment = await prisma.guidanceEnrollment.create({ data: { userId: f.student.id, trackId: secondTrack.id, trackVersionId: secondVersion.id, packageId, packageVersionId, status: 'ACTIVE', paidAt: f.now, entitlementSnapshot: f.enrollment.entitlementSnapshot!, startsAt: f.now, endsAt: f.enrollment.endsAt } });
    const otherAccount = await seededAccount(app, prisma, 'actions-other-mentor@fixture.test', 'MENTOR');
    const otherMentor = await prisma.guidanceMentor.create({ data: { userId: otherAccount.id, families: ['PROGRAMMING'], maxActive: 10, createdById: admin.id } });
    await prisma.guidanceMentorAssignment.create({ data: { enrollmentId: enrollment.id, mentorId: otherMentor.id, assignedById: admin.id, reason: 'اختبار تزامن مسارين' } });
    await prisma.$transaction((tx) => ledger().grantInTx(tx, { enrollmentId: enrollment.id, key: 'mentor.sessions.total', quantity: 4, idempotencyKey: randomUUID(), reason: 'synthetic fixture' }));
    const startAt = new Date(f.now.getTime() + 6 * DAY); const endAt = new Date(startAt.getTime() + 30 * 60_000);
    const slots = await Promise.all([mentor.guidanceId, otherMentor.id].map((mentorId) => prisma.guidanceMentorSlot.create({ data: { mentorId, createdById: admin.id, startAt, endAt, minutes: 30, meetingUrl: 'https://meet.fixture.test/overlap' } })));
    const outcomes = await Promise.all([
      sessions().book({ userId: f.student.id, enrollmentId: f.enrollment.id, slotId: slots[0]!.id, agenda: 'موعد المسار الأول', minLeadHours: 0, now: f.now }),
      sessions().book({ userId: f.student.id, enrollmentId: enrollment.id, slotId: slots[1]!.id, agenda: 'موعد المسار الثاني', minLeadHours: 0, now: f.now }),
    ]);
    expect(outcomes.filter((r) => r.ok)).toHaveLength(1);
  });

  it('intro slot creation conflicts with an existing paid mentor slot', async () => {
    const now = new Date(); const startAt = new Date(now.getTime() + 20 * DAY);
    await prisma.guidanceMentorSlot.create({ data: { mentorId: mentor.guidanceId, createdById: mentor.id, startAt, endAt: new Date(startAt.getTime() + 30 * 60_000), minutes: 30, meetingUrl: 'https://meet.fixture.test/paid' } });
    const result = await app.get<GuidanceIntroPrismaRepository>(GUIDANCE_INTRO_REPOSITORY).createSlots(mentor.id, admin.id, [new Date(startAt.getTime() + 5 * 60_000)], 'https://meet.fixture.test/intro', 15);
    expect(result.created).toHaveLength(0); expect(result.conflicts).toHaveLength(1);
  });

  it('paid and intro slot publication use a shared mentor lock under concurrency', async () => {
    const now = new Date(); const startAt = new Date(now.getTime() + 25 * DAY);
    const [paid, intro] = await Promise.all([
      sessions().createSlots({ mentorId: mentor.guidanceId, mentorUserId: mentor.id, starts: [startAt], minutes: 30, meetingUrl: 'https://meet.fixture.test/paid', actorId: admin.id }),
      app.get<GuidanceIntroPrismaRepository>(GUIDANCE_INTRO_REPOSITORY).createSlots(mentor.id, admin.id, [startAt], 'https://meet.fixture.test/intro', 15),
    ]);
    expect(Number(paid.ok) + Number(intro.created.length === 1)).toBe(1);
  });

  it('intro booking racing a paid booking cannot double-book the same student', async () => {
    const f = await fixture();
    const host = await seededAccount(app, prisma, 'actions-free-host@fixture.test', 'MENTOR');
    const startAt = new Date(f.now.getTime() + 10 * DAY); const endAt = new Date(startAt.getTime() + 30 * 60_000);
    const paidSlot = await prisma.guidanceMentorSlot.create({ data: { mentorId: mentor.guidanceId, createdById: admin.id, startAt, endAt, minutes: 30, meetingUrl: 'https://meet.fixture.test/paid-race' } });
    const introSlot = await prisma.guidanceIntroSlot.create({ data: { hostId: host.id, createdById: admin.id, startAt, endAt: new Date(startAt.getTime() + 15 * 60_000), meetingUrl: 'https://meet.fixture.test/intro-race' } });
    const [paid, intro] = await Promise.all([
      sessions().book({ userId: f.student.id, enrollmentId: f.enrollment.id, slotId: paidSlot.id, agenda: 'موعد مدفوع في اختبار التزامن', minLeadHours: 0, now: f.now }),
      app.get<GuidanceIntroPrismaRepository>(GUIDANCE_INTRO_REPOSITORY).book({ userId: f.student.id, slotId: introSlot.id, reason: 'جلسة تعريفية مستقلة', dailyCap: 100, dayFrom: new Date(startAt.getTime() - DAY), dayTo: new Date(startAt.getTime() + DAY), minStart: f.now }),
    ]);
    expect(Number(paid.ok) + Number(intro.ok)).toBe(1);
  });
});

