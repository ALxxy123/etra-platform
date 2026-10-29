import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { GuidanceEntitlementLedger } from '../src/modules/guidance/packages/entitlement-ledger.service';
import { GuidanceExpiryScheduler } from '../src/modules/guidance/expiry/guidance-expiry.scheduler';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema, TEST_DATABASE_URL, unwrap } from './e2e-setup';
import { auth, publishPackage, publishTrack, seededAccount, setGuidanceEnabled } from './guidance-e2e-helpers';

const describeE2E = hasTestDatabase ? describe : describe.skip;
const DAY = 86_400_000;
type Account = { id: string; token: string };
type Grant = { id: string; enrollmentId: string; status: string; endsAt: string; replayed?: boolean };

/** Real HTTP/JWT/role/DTO/transaction/ledger tests. No payment or mail provider is called. */
describeE2E('private Guidance administrative grants (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin: Account;
  let trackId: string;
  let versionId: string;
  let packageVersionId: string;
  let secondTrack: string;
  let sequence = 0;
  const student = () => seededAccount(app, prisma, `private-student-${++sequence}@guidance.test`, 'STUDENT', `طالب تجريبي ${sequence}`);
  const grantInput = (userId: string, extras: Record<string, unknown> = {}) => ({
    userId, trackId, packageVersionId, requestKey: randomUUID(),
    startsAt: new Date(Date.now() - DAY).toISOString(), endsAt: new Date(Date.now() + 14 * DAY).toISOString(),
    reason: 'INTERNAL_TEST — حساب محلي مخصص للاختبار', ...extras,
  });
  const create = (body: object) => auth(http().post('/api/guidance/admin/access-grants'), admin.token).send(body);
  const launch = (id: string, state: string, disabled = false) => auth(http().put(`/api/guidance/admin/tracks/${id}/launch`), admin.token)
    .send({ launchState: state, emergencyDisabled: disabled, reason: disabled ? 'إيقاف أمني اختباري موثق' : 'اعتماد تجربة خاصة محلية' });

  /** Explicit expired history fixture: no payment, no plan approval shortcut and no earned evidence. */
  async function expiredGrant(mentorId?: string) {
    const account = await student();
    const offer = await prisma.guidancePackageVersion.findUniqueOrThrow({ where: { id: packageVersionId } });
    const startsAt = new Date(Date.now() - 10 * DAY);
    const endsAt = new Date(Date.now() - DAY);
    const enrollment = await prisma.guidanceEnrollment.create({ data: {
      userId: account.id, trackId, trackVersionId: versionId, packageId: offer.packageId, packageVersionId,
      status: 'EXPIRED', accessOrigin: 'INTERNAL_GRANT', startsAt, endsAt, entitlementSnapshot: offer.entitlements,
    } });
    const grant = await prisma.guidanceAccessGrant.create({ data: {
      userId: account.id, trackId, packageVersionId, enrollmentId: enrollment.id, startsAt, endsAt,
      requestKey: randomUUID(), reason: 'INTERNAL_TEST — تاريخ منحة منتهية لاختبار الاستعادة', grantedById: admin.id,
    } });
    if (mentorId) await prisma.guidanceMentorAssignment.create({ data: { enrollmentId: enrollment.id, mentorId, assignedById: admin.id, reason: 'تكليف اختبار سابق محفوظ' } });
    return { grant, enrollment, account };
  }

  beforeAll(async () => {
    const target = new URL(TEST_DATABASE_URL!);
    if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(target.hostname) || target.pathname !== '/etra_test') {
      throw new Error('Private grant suite requires isolated loopback etra_test');
    }
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    admin = await seededAccount(app, prisma, 'private-admin@guidance.test', 'ADMIN', 'إدارة الاختبار');
    await setGuidanceEnabled(http, admin.token, true);
    ({ trackId, versionId } = await publishTrack(http, admin.token, 'private-web', ['private-web-a', 'private-web-b']));
    ({ trackId: secondTrack } = await publishTrack(http, admin.token, 'private-design', ['private-design-a', 'private-design-b']));
    const packageId = await publishPackage(http, admin.token, 'private-basic', 'BASIC', 3);
    packageVersionId = (await prisma.guidancePackageVersion.findFirstOrThrow({ where: { packageId, status: 'PUBLISHED' } })).id;
    await launch(trackId, 'PRIVATE').expect(200);
    await launch(secondTrack, 'PRIVATE').expect(200);
  }, 300_000);

  afterAll(async () => { vi.unstubAllGlobals(); await app?.close(); });

  it('does not make published content public and does not permit anonymous or ordinary student administration', async () => {
    await http().get('/api/guidance/tracks').expect(404);
    const ordinary = await student();
    await auth(http().get('/api/guidance/tracks/private-web'), ordinary.token).expect(404);
    const forbidden = await auth(http().post('/api/guidance/admin/access-grants'), ordinary.token).send(grantInput(ordinary.id));
    expect([403, 404]).toContain(forbidden.status);
    const track = await prisma.guidanceTrack.findUniqueOrThrow({ where: { id: trackId } });
    expect(track.launchState).toBe('PRIVATE');
  });

  it('lists grantable students without a search, narrows by name or email, and counts their active grants', async () => {
    const granted = await student();
    const fresh = await student();
    await create(grantInput(granted.id)).expect(201);
    const mentor = await seededAccount(app, prisma, `private-picker-mentor-${sequence}@guidance.test`, 'MENTOR', 'مرشد لا يظهر في المنح');
    type Row = { id: string; fullName: string; email: string; avatarUrl: string | null; activeGrants: number };
    const all = unwrap<Row[]>((await auth(http().get('/api/guidance/admin/access-grants/candidates'), admin.token).expect(200)).body);
    expect(all.map((row) => row.id)).toEqual(expect.arrayContaining([granted.id, fresh.id]));
    expect(all.some((row) => row.id === mentor.id)).toBe(false);
    expect(all.find((row) => row.id === granted.id)?.activeGrants).toBe(1);
    expect(all.find((row) => row.id === fresh.id)?.activeGrants).toBe(0);
    const narrowed = unwrap<Row[]>((await auth(http().get(`/api/guidance/admin/access-grants/candidates?q=${encodeURIComponent(`طالب تجريبي ${sequence}`)}`), admin.token).expect(200)).body);
    expect(narrowed.map((row) => row.id)).toEqual([fresh.id]);
    const ordinary = await auth(http().get('/api/guidance/admin/access-grants/candidates'), fresh.token);
    expect([403, 404]).toContain(ordinary.status);
  });

  it('creates one enrollment and one credit grant for concurrent retries without a payment, invoice or revenue', async () => {
    const account = await student();
    const body = grantInput(account.id);
    const beforePayments = await prisma.payment.count();
    const beforeInvoices = await prisma.invoice.count();
    const replies = await Promise.all([create(body), create(body)]);
    expect(replies.map((r) => r.status)).toEqual([201, 201]);
    const [first, second] = replies.map((r) => unwrap<Grant>(r.body));
    expect(first!.id).toBe(second!.id);
    expect([first!.replayed, second!.replayed].sort()).toEqual([false, true]);
    expect(await prisma.guidanceAccessGrant.count({ where: { userId: account.id } })).toBe(1);
    const enrollment = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: first!.enrollmentId } });
    expect(enrollment.accessOrigin).toBe('INTERNAL_GRANT');
    expect(enrollment.status).toBe('PENDING_MATCH');
    expect(enrollment.paidAt).toBeNull();
    expect(enrollment.price).toBeNull();
    expect(enrollment.startsAt?.toISOString()).toBe(body.startsAt);
    expect(enrollment.endsAt?.toISOString()).toBe(body.endsAt);
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: enrollment.id, type: 'GRANT' } })).toBe(1);
    expect(await prisma.guidanceEntitlementBalance.findFirstOrThrow({ where: { enrollmentId: enrollment.id } })).toMatchObject({ granted: 3, consumed: 0, reserved: 0 });
    expect(await prisma.payment.count()).toBe(beforePayments);
    expect(await prisma.invoice.count()).toBe(beforeInvoices);
    expect(await prisma.guidanceEnrollmentPayment.count({ where: { enrollmentId: enrollment.id } })).toBe(0);
    expect(await prisma.guidanceAudit.count({ where: { action: 'access.grant.create', entityId: first!.id } })).toBe(1);
    await auth(http().get('/api/guidance/tracks/private-web'), account.token).expect(200);
    await auth(http().get('/api/guidance/tracks/private-design'), account.token).expect(404);
  });

  it('serializes different request keys for the same student and track and detects reused keys with changed intent', async () => {
    const account = await student();
    const body = grantInput(account.id);
    const replies = await Promise.all([create(body), create({ ...body, requestKey: randomUUID() })]);
    expect(replies.map((r) => r.status).sort()).toEqual([201, 409]);
    const successful = replies.find((r) => r.status === 201)!;
    const grant = unwrap<Grant>(successful.body);
    const stored = await prisma.guidanceAccessGrant.findUniqueOrThrow({ where: { id: grant.id } });
    await create({ ...body, requestKey: stored.requestKey, reason: 'قصد مختلف لهذا المفتاح' }).expect(409);
    expect(await prisma.guidanceEnrollment.count({ where: { userId: account.id, trackId } })).toBe(1);
  });

  it('extends the same learning record without replenishing credits and preserves submitted work', async () => {
    const account = await student();
    const originalRequest = grantInput(account.id);
    const grant = unwrap<Grant>((await create(originalRequest).expect(201)).body);
    const baseline = await prisma.guidanceChallenge.findFirstOrThrow({ where: { milestone: { versionId }, isBaseline: true } });
    const submission = await prisma.guidanceSubmission.create({
      data: { enrollmentId: grant.enrollmentId, kind: 'BASELINE', challengeId: baseline.id, attempt: 1, evidence: [{ type: 'GIT_COMMIT', url: 'https://github.com/test/fixture', commitSha: 'a'.repeat(40) }], submittedById: account.id },
    });
    const later = new Date(new Date(grant.endsAt).getTime() + 7 * DAY).toISOString();
    await auth(http().patch(`/api/guidance/admin/access-grants/${grant.id}/extend`), admin.token).send({ endsAt: later, reason: 'تمديد تجربة مراجعة المشروع' }).expect(200);
    expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: grant.enrollmentId } })).endsAt?.toISOString()).toBe(later);
    expect(await prisma.guidanceSubmission.findUnique({ where: { id: submission.id } })).not.toBeNull();
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: grant.enrollmentId, type: 'GRANT' } })).toBe(1);
    expect(await prisma.guidanceAudit.count({ where: { action: 'access.grant.extend', entityId: grant.id } })).toBe(1);
    const replay = unwrap<Grant>((await create(originalRequest).expect(201)).body);
    expect(replay.id).toBe(grant.id);
    expect(replay.replayed).toBe(true);
    expect(replay.endsAt).toBe(later);
    await expect(prisma.guidanceAccessGrant.update({ where: { id: grant.id }, data: { endsAt: new Date(originalRequest.endsAt) } })).rejects.toThrow();
    await expect(prisma.guidanceEnrollment.update({ where: { id: grant.enrollmentId }, data: { price: 1, paidAt: new Date() } })).rejects.toThrow();
  });

  it('revokes immediately, releases a booked session once and retains learning history under concurrent retries', async () => {
    const account = await student();
    const grant = unwrap<Grant>((await create(grantInput(account.id)).expect(201)).body);
    const mentorAccount = await seededAccount(app, prisma, 'private-revoke-mentor@guidance.test', 'MENTOR');
    const mentor = await prisma.guidanceMentor.create({ data: { userId: mentorAccount.id, createdById: admin.id, families: ['PROGRAMMING'], maxActive: 4 } });
    const slot = await prisma.guidanceMentorSlot.create({ data: { mentorId: mentor.id, createdById: mentorAccount.id, startAt: new Date(Date.now() + DAY), endAt: new Date(Date.now() + DAY + 1_800_000), minutes: 30, meetingUrl: 'https://meet.test/local' } });
    const reservation = await app.get(GuidanceEntitlementLedger).reserve({ enrollmentId: grant.enrollmentId, key: 'mentor.sessions.total', quantity: 1, idempotencyKey: `private-test:${grant.id}`, reason: 'حجز اختبار مصطنع' });
    const session = await prisma.guidanceSession.create({ data: { enrollmentId: grant.enrollmentId, mentorId: mentor.id, slotId: slot.id, purpose: 'DIAGNOSIS', startAt: slot.startAt, endAt: slot.endAt, agenda: 'جلسة تحقق محلية', reservationId: reservation.entryId } });
    const revoke = () => auth(http().post(`/api/guidance/admin/access-grants/${grant.id}/revoke`), admin.token).send({ reason: 'انتهت التجربة الخاصة لهذا الحساب' });
    const replies = await Promise.all([revoke(), revoke()]);
    expect(replies.map((r) => r.status)).toEqual([201, 201]);
    expect((await prisma.guidanceSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('CANCELLED_BY_STAFF');
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: grant.enrollmentId, type: 'RELEASE' } })).toBe(1);
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: grant.enrollmentId, type: 'REVOKE' } })).toBe(1);
    expect(await prisma.guidanceAudit.count({ where: { action: 'access.grant.revoke', entityId: grant.id } })).toBe(1);
    expect(await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: grant.enrollmentId } })).toMatchObject({ status: 'CANCELLED', cancelReason: 'trial_grant_revoked' });
    await auth(http().get('/api/guidance/tracks/private-web'), account.token).expect(404);
    await auth(http().patch(`/api/guidance/admin/access-grants/${grant.id}/extend`), admin.token).send({ endsAt: new Date(Date.now() + 60 * DAY).toISOString(), reason: 'لا يجوز إعادة تفعيل مسحوب بالتمديد' }).expect(409);
  });

  it('does not activate a future grant early and rejects inactive or non-student accounts', async () => {
    const account = await student();
    await create(grantInput(account.id, { startsAt: new Date(Date.now() + 2 * DAY).toISOString() })).expect(201);
    await auth(http().get('/api/guidance/tracks/private-web'), account.token).expect(404);
    await create(grantInput(admin.id)).expect(404);
  });

  it('freezes the selected track offer in grants and does not permit rewriting a published monthly offer', async () => {
    const pkg = unwrap<{ id: string }>((await auth(http().post('/api/guidance/admin/packages'), admin.token)
      .send({ slug: 'private-track-specific', name: 'اختبار استحقاقات لكل مسار', tier: 'PRO' }).expect(201)).body);
    const version = unwrap<{ id: string }>((await auth(http().post(`/api/guidance/admin/packages/${pkg.id}/versions`), admin.token).expect(201)).body);
    await auth(http().put(`/api/guidance/admin/package-versions/${version.id}`), admin.token).send({
      price: 499, durationWeeks: 4, billingModel: 'MONTHLY', summary: 'لقطة اختبار شهرية تختلف جلساتها لكل مسار', outcome: 'تقييم اختبار محلي',
      entitlements: [{ key: 'mentor.sessions.total', value: 3 }],
      perTrackOffers: [{ trackId, price: 199, entitlements: [{ key: 'mentor.sessions.total', value: 1 }] }],
    }).expect(200);
    await auth(http().post(`/api/guidance/admin/package-versions/${version.id}/publish`), admin.token).expect(200);
    const first = await student();
    const other = await student();
    const grant = unwrap<Grant>((await create(grantInput(first.id, { packageVersionId: version.id })).expect(201)).body);
    const second = unwrap<Grant>((await create(grantInput(other.id, { trackId: secondTrack, packageVersionId: version.id })).expect(201)).body);
    expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: grant.enrollmentId } })).entitlementSnapshot).toEqual([{ key: 'mentor.sessions.total', value: 1 }]);
    expect(await prisma.guidanceEntitlementBalance.findFirstOrThrow({ where: { enrollmentId: grant.enrollmentId } })).toMatchObject({ granted: 1 });
    expect(await prisma.guidanceEntitlementBalance.findFirstOrThrow({ where: { enrollmentId: second.enrollmentId } })).toMatchObject({ granted: 3 });
    expect(await prisma.guidanceSubscription.count({ where: { enrollmentId: { in: [grant.enrollmentId, second.enrollmentId] } } })).toBe(0);
    await expect(prisma.guidancePackageVersion.update({ where: { id: version.id }, data: { price: 500 } })).rejects.toThrow();
  });

  it('rechecks global and per-track assigned-mentor capacity before reviving an expired grant', async () => {
    const mentorAccount = await seededAccount(app, prisma, 'private-capacity-mentor@guidance.test', 'MENTOR');
    const mentor = await prisma.guidanceMentor.create({ data: { userId: mentorAccount.id, createdById: admin.id, families: ['PROGRAMMING'], maxActive: 1,
      tracks: { create: [{ trackId, maxActive: 1 }, { trackId: secondTrack, maxActive: null }] } } });
    const occupiedStudent = await student();
    const occupied = unwrap<Grant>((await create(grantInput(occupiedStudent.id, { trackId: secondTrack })).expect(201)).body);
    await prisma.guidanceMentorAssignment.create({ data: { enrollmentId: occupied.enrollmentId, mentorId: mentor.id, assignedById: admin.id, reason: 'تكليف اختبار يشغل السعة العامة' } });
    const target = await expiredGrant(mentor.id);
    const endsAt = new Date(Date.now() + 14 * DAY).toISOString();
    const extend = () => auth(http().patch(`/api/guidance/admin/access-grants/${target.grant.id}/extend`), admin.token).send({ endsAt, reason: 'إعادة تفعيل تجربة محفوظة' });
    await extend().expect(409);
    expect((await prisma.guidanceAccessGrant.findUniqueOrThrow({ where: { id: target.grant.id } })).endsAt).toEqual(target.grant.endsAt);
    expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: target.enrollment.id } })).status).toBe('EXPIRED');
    await prisma.guidanceMentor.update({ where: { id: mentor.id }, data: { maxActive: 5 } });
    const sameTrackStudent = await student();
    const sameTrack = unwrap<Grant>((await create(grantInput(sameTrackStudent.id)).expect(201)).body);
    await prisma.guidanceMentorAssignment.create({ data: { enrollmentId: sameTrack.enrollmentId, mentorId: mentor.id, assignedById: admin.id, reason: 'تكليف اختبار يشغل سعة المسار' } });
    await extend().expect(409);
    expect(await prisma.guidanceAudit.count({ where: { entityId: target.grant.id, action: 'access.grant.extend' } })).toBe(0);
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: target.enrollment.id } })).toBe(0);
    await prisma.guidanceMentorTrack.update({ where: { mentorId_trackId: { mentorId: mentor.id, trackId } }, data: { maxActive: 2 } });
    await extend().expect(200);
    expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: target.enrollment.id } })).status).toBe('DIAGNOSIS');
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: target.enrollment.id } })).toBe(0);
    const unassigned = await expiredGrant();
    await auth(http().patch(`/api/guidance/admin/access-grants/${unassigned.grant.id}/extend`), admin.token).send({ endsAt, reason: 'إعادة تجربة تنتظر التعيين' }).expect(200);
    expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: unassigned.enrollment.id } })).status).toBe('PENDING_MATCH');
  });

  it('serializes competing expired-grant revivals against the same remaining mentor seat', async () => {
    const mentorAccount = await seededAccount(app, prisma, 'private-concurrent-revival@guidance.test', 'MENTOR');
    const mentor = await prisma.guidanceMentor.create({ data: { userId: mentorAccount.id, createdById: admin.id, families: ['PROGRAMMING'], maxActive: 1, tracks: { create: { trackId, maxActive: 1 } } } });
    const [first, second] = await Promise.all([expiredGrant(mentor.id), expiredGrant(mentor.id)]);
    const endsAt = new Date(Date.now() + 14 * DAY).toISOString();
    const responses = await Promise.all([first, second].map((target) => auth(http().patch(`/api/guidance/admin/access-grants/${target.grant.id}/extend`), admin.token).send({ endsAt, reason: 'إعادة تفعيل متزامنة لاختبار آخر مقعد' })));
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    const ids = [first.enrollment.id, second.enrollment.id];
    expect(await prisma.guidanceEnrollment.count({ where: { id: { in: ids }, status: 'DIAGNOSIS' } })).toBe(1);
    expect(await prisma.guidanceAudit.count({ where: { entityId: { in: [first.grant.id, second.grant.id] }, action: 'access.grant.extend' } })).toBe(1);
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: { in: ids } } })).toBe(0);
  });

  it('keeps existing access during enrollment closure and applies independent emergency suspension', async () => {
    const account = await student();
    await create(grantInput(account.id)).expect(201);
    await launch(trackId, 'ENROLLMENT_PAUSED').expect(200);
    await auth(http().get('/api/guidance/tracks/private-web'), account.token).expect(200);
    const another = await student();
    await create(grantInput(another.id)).expect(409);
    await launch(trackId, 'ENROLLMENT_PAUSED', true).expect(200);
    await auth(http().get('/api/guidance/tracks/private-web'), account.token).expect(404);
    await launch(trackId, 'PRIVATE').expect(200);
  });

  it('expires dated grants before plan activation and preserves history without financial records', async () => {
    const pending = await student();
    const diagnosis = await student();
    const grants = await Promise.all([pending, diagnosis].map(async (account) => unwrap<Grant>((await create(grantInput(account.id)).expect(201)).body)));
    await prisma.guidanceEnrollment.update({ where: { id: grants[1].enrollmentId }, data: { status: 'DIAGNOSIS' } });
    const now = new Date(Date.now() + 15 * DAY);
    const scheduler = app.get(GuidanceExpiryScheduler);
    await scheduler.run(now);
    const ids = grants.map((grant) => grant.enrollmentId);
    expect(await prisma.guidanceEnrollment.count({ where: { id: { in: ids }, status: 'EXPIRED' } })).toBe(2);
    expect(await prisma.guidanceAccessGrant.count({ where: { enrollmentId: { in: ids } } })).toBe(2);
    expect(await prisma.guidanceEnrollmentPayment.count({ where: { enrollmentId: { in: ids } } })).toBe(0);
    expect((await scheduler.run(now)).expired).toBe(0);
  });

  it('supports audited launch recovery while globally disabled, without exposing it to students', async () => {
    await setGuidanceEnabled(http, admin.token, false);
    await launch(trackId, 'PRIVATE', true).expect(200);
    const ordinary = await student();
    const denied = await auth(http().get('/api/guidance/admin/access-grants'), ordinary.token);
    expect([403, 404]).toContain(denied.status);
    await launch(trackId, 'PRIVATE').expect(200);
    await setGuidanceEnabled(http, admin.token, true);
    expect(await prisma.guidanceAudit.count({ where: { action: 'track.launch.update', entityId: trackId } })).toBeGreaterThan(1);
  });
});
