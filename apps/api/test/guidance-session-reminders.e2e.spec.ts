import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema, unwrap } from './e2e-setup';
import { auth, paidEnrollment, publishPackage, publishTrack, seededAccount, setGuidanceEnabled, stubStreamPay } from './guidance-e2e-helpers';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { GuidanceSessionRemindersScheduler } from '../src/modules/guidance/sessions/session-reminders.scheduler';
import { isCurrentSessionReminder, sessionReminderMetadata } from '../src/modules/guidance/sessions/session-reminder-validity';
import { toMailIntent } from '../src/modules/guidance/mail/guidance-mail.rules';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { GuidanceAvailabilityService } from '../src/modules/guidance/core/guidance-availability.service';

/** Dedicated PostgreSQL only: proves cross-instance persistence, row locks and live eligibility. */
const describeE2E = hasTestDatabase ? describe : describe.skip;
const HOUR = 3_600_000;

describeE2E('تذكير جلسات الإرشاد (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin: { token: string; id: string };
  let mentor: { token: string; id: string; guidanceId: string };
  let trackId: string;
  let packageId: string;
  let serial = 0;
  const pendingCleanup: { token: string; sessionId: string; userId: string }[] = [];

  const scheduler = () => app.get(GuidanceSessionRemindersScheduler);
  const noticesFor = (sessionId: string) => prisma.notification.findMany({
    where: { dedupeKey: { startsWith: `guidance-session:${sessionId}:reminder:` } },
  });

  async function booking() {
    const n = ++serial;
    const now = new Date();
    const student = await seededAccount(app, prisma, `reminder-student-${n}@fixture.test`, 'STUDENT');
    const enrollment = await paidEnrollment(http, prisma, student.token, packageId, trackId);
    await auth(http().post(`/api/guidance/admin/enrollments/${enrollment.enrollmentId}/assign`), admin.token)
      .send({
        mentorId: mentor.guidanceId, replaceMentorId: null,
        reason: 'مرشد مؤهل ومتفرغ لاختبار تذكير الجلسة',
        requirements: { language: 'ar', levelKey: 'L1' },
      }).expect(200);
    const originalStart = new Date(now.getTime() + (48 + n * 2) * HOUR);
    await auth(http().post('/api/guidance/mentor/slots'), mentor.token)
      .send({ startsAt: [originalStart.toISOString()], minutes: 30, meetingUrl: 'https://meet.test/reminder-private' }).expect(201);
    const slot = await prisma.guidanceMentorSlot.findFirstOrThrow({
      where: { mentorId: mentor.guidanceId, startAt: originalStart },
    });
    const result = await auth(http().post(`/api/guidance/enrollments/${enrollment.enrollmentId}/sessions`), student.token)
      .send({ slotId: slot.id, agenda: 'مراجعة الهدف ونتيجة التقييم والتحدي الأساسي' }).expect(201);
    const sessionId = unwrap<{ id?: string; sessionId?: string }>(result.body);
    const session = await prisma.guidanceSession.findUniqueOrThrow({ where: { id: sessionId.id ?? sessionId.sessionId! } });
    // The API enforces future lead time; move only this synthetic booked fixture into the reminder window.
    const startAt = new Date(now.getTime() + (3 + n) * HOUR);
    const endAt = new Date(startAt.getTime() + HOUR / 2);
    await prisma.guidanceMentorSlot.update({ where: { id: slot.id }, data: { startAt, endAt } });
    await prisma.guidanceSession.update({ where: { id: session.id }, data: { startAt, endAt } });
    pendingCleanup.push({ token: student.token, userId: student.id, sessionId: session.id });
    return { now, student, enrollmentId: enrollment.enrollmentId, sessionId: session.id, slotId: slot.id, startAt, endAt };
  }

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    stubStreamPay('session-reminder');
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    admin = await seededAccount(app, prisma, 'reminder-admin@fixture.test', 'ADMIN');
    await setGuidanceEnabled(http, admin.token, true);
    ({ trackId } = await publishTrack(http, admin.token, 'reminder-backend', ['reminder-api', 'reminder-sql']));
    packageId = await publishPackage(http, admin.token, 'reminder-basic', 'BASIC', 2);
    const account = await seededAccount(app, prisma, 'reminder-mentor@fixture.test', 'MENTOR');
    const result = await auth(http().post('/api/guidance/admin/mentors'), admin.token)
      .send({
        userId: account.id, families: ['PROGRAMMING'], trackIds: [trackId], maxActive: 30,
        eligibility: {
          languages: ['ar'], tracks: [{ trackId, levelKeys: ['L1'] }], weeklyMinutes: 2400,
          availableUntil: new Date(Date.now() + 180 * 24 * HOUR).toISOString(),
          verificationNote: 'تم التحقق من أهلية المرشد ووقته في بيانات الاختبار المصطنعة',
        },
      }).expect(201);
    mentor = { ...account, guidanceId: unwrap<{ id: string }>(result.body).id };
  }, 300_000);

  afterEach(async () => {
    if (!app) return;
    await setGuidanceEnabled(http, admin.token, true);
    for (const item of pendingCleanup.splice(0)) {
      await prisma.user.update({ where: { id: item.userId }, data: { status: 'ACTIVE' } });
      const session = await prisma.guidanceSession.findUniqueOrThrow({ where: { id: item.sessionId } });
      if (session.status === 'BOOKED') {
        await auth(http().post(`/api/guidance/sessions/${item.sessionId}/cancel`), item.token).expect(200);
      }
    }
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  it('عاملان متزامنان وإعادة التشغيل ينتجان إشعاراً واحداً محفوظاً بهوية الموعد', async () => {
    const b = await booking();
    const second = new GuidanceSessionRemindersScheduler(prisma, app.get(NotificationsService), app.get(GuidanceAvailabilityService));
    const counts = await Promise.all([scheduler().run(b.now), second.run(b.now)]);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(1);
    expect(await scheduler().run(b.now)).toBe(0);
    const notices = await noticesFor(b.sessionId);
    expect(notices).toHaveLength(1);
    expect(notices[0]!.userId).toBe(b.student.id);
    const metadata = sessionReminderMetadata(notices[0]!.data)!;
    expect(metadata).toMatchObject({ sessionId: b.sessionId, slotId: b.slotId, enrollmentId: b.enrollmentId, rescheduleCount: 0 });
    const intent = toMailIntent(notices[0]!);
    expect(intent?.data?.guidanceSessionReminder).toEqual(metadata);
    expect(JSON.stringify(intent)).not.toContain('reminder-private');
    expect(await isCurrentSessionReminder(prisma, metadata, b.student.id, b.now)).toBe(true);
    expect(await isCurrentSessionReminder(prisma, metadata, admin.id, b.now)).toBe(false);
  });

  it('الإلغاء قبل الفحص لا يرسل، والإلغاء بعد الحفظ يبطل أهلية البريد المؤجل', async () => {
    const b = await booking();
    expect(await scheduler().run(b.now)).toBe(1);
    const metadata = sessionReminderMetadata((await noticesFor(b.sessionId))[0]!.data)!;
    await auth(http().post(`/api/guidance/sessions/${b.sessionId}/cancel`), b.student.token).expect(200);
    expect(await scheduler().run(b.now)).toBe(0);
    expect(await isCurrentSessionReminder(prisma, metadata, b.student.id, b.now)).toBe(false);
    const cancelled = await booking();
    await auth(http().post(`/api/guidance/sessions/${cancelled.sessionId}/cancel`), cancelled.student.token).expect(200);
    expect(await scheduler().run(cancelled.now)).toBe(0);
    expect(await noticesFor(cancelled.sessionId)).toHaveLength(0);
  });

  it('نقل الموعد يبطل هوية البريد القديم ويصدر تذكيراً واحداً للموعد الحالي', async () => {
    const b = await booking();
    expect(await scheduler().run(b.now)).toBe(1);
    const metadata = sessionReminderMetadata((await noticesFor(b.sessionId))[0]!.data)!;
    const startAt = new Date(b.startAt.getTime() + HOUR);
    const endAt = new Date(b.endAt.getTime() + HOUR);
    await prisma.guidanceMentorSlot.update({ where: { id: b.slotId }, data: { startAt, endAt } });
    await prisma.guidanceSession.update({ where: { id: b.sessionId }, data: { startAt, endAt, rescheduleCount: { increment: 1 } } });
    expect(await isCurrentSessionReminder(prisma, metadata, b.student.id, b.now)).toBe(false);
    expect(await scheduler().run(b.now)).toBe(1);
    expect(await scheduler().run(b.now)).toBe(0);
    expect(await noticesFor(b.sessionId)).toHaveLength(2);
  });

  it('لا تذكير للموعد الملغى أو الحساب الموقوف أو اشتراك متوقف أو منتهي', async () => {
    const b = await booking();
    await prisma.guidanceMentorSlot.update({ where: { id: b.slotId }, data: { cancelledAt: b.now } });
    expect(await scheduler().run(b.now)).toBe(0);
    await prisma.guidanceMentorSlot.update({ where: { id: b.slotId }, data: { cancelledAt: null } });
    await prisma.user.update({ where: { id: b.student.id }, data: { status: 'SUSPENDED' } });
    expect(await scheduler().run(b.now)).toBe(0);
    await prisma.user.update({ where: { id: b.student.id }, data: { status: 'ACTIVE' } });
    await prisma.guidanceEnrollment.update({ where: { id: b.enrollmentId }, data: { status: 'PAUSED' } });
    expect(await scheduler().run(b.now)).toBe(0);
    await prisma.guidanceEnrollment.update({ where: { id: b.enrollmentId }, data: { status: 'DIAGNOSIS', endsAt: b.startAt } });
    expect(await scheduler().run(b.now)).toBe(0);
    expect(await noticesFor(b.sessionId)).toHaveLength(0);
  });

  it('مفتاح الإيقاف يمنع التذكير ثم يسمح به مرة واحدة عند إعادة التفعيل', async () => {
    const b = await booking();
    await setGuidanceEnabled(http, admin.token, false);
    expect(await scheduler().run(b.now)).toBe(0);
    expect(await noticesFor(b.sessionId)).toHaveLength(0);
    await setGuidanceEnabled(http, admin.token, true);
    expect(await scheduler().run(b.now)).toBe(1);
  });
});
