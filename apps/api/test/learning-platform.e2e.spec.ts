import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { OpenRouterClient } from '../src/modules/ai-support/openrouter.client';
import { BootcampFunnelService } from '../src/modules/courses/bootcamp-funnel.service';
import { BootcampWaitlistService } from '../src/modules/courses/bootcamp-waitlist.service';
import { LearningActivityService } from '../src/modules/enrollments/learning-activity.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema, unwrap } from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('learning platform extensions', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const sign = (id: string) => new JwtService({ secret: process.env.JWT_ACCESS_SECRET }).sign({ sub: id });
  const auth = (id: string) => `Bearer ${sign(id)}`;
  const student = (role: 'STUDENT' | 'ADMIN' | 'MENTOR' = 'STUDENT') => prisma.user.create({
    data: { email: `${randomUUID()}@learn.test`, fullName: 'اسم تجريبي خاص', status: 'ACTIVE', role },
  });
  const course = (seats?: number) => prisma.course.create({
    data: { slug: `learn-${randomUUID()}`, title: 'معسكر الاختبار', kind: 'BOOTCAMP', deliveryMode: 'RECORDED', status: 'PUBLISHED', price: 500, seats },
  });
  const enrollment = (studentId: string, courseId: string) => prisma.enrollment.create({ data: { studentId, courseId } });
  const lesson = async (courseId: string, type: 'VIDEO' | 'TEXT' = 'VIDEO', description?: string) => {
    const module = await prisma.module.create({ data: { courseId, title: 'الوحدة الأولى' } });
    return prisma.lesson.create({ data: { moduleId: module.id, title: 'مقدمة', type, description, durationSeconds: 1200 } });
  };

  beforeAll(async () => {
    applyTestEnv();
    process.env.SCHEDULER_ENABLED = 'false';
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
  });
  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); });

  it('alerts a waiting student exactly once when a seat becomes available', async () => {
    const [camp, holder, learner] = await Promise.all([course(1), student(), student()]);
    const seat = await enrollment(holder.id, camp.id);
    const path = `/api/courses/bootcamps/${camp.id}/waitlist`;
    await http().put(path).set('Authorization', auth(learner.id)).send({}).expect(200);
    await http().put(path).set('Authorization', auth(learner.id)).send({}).expect(200);
    const dispatch = app.get(BootcampWaitlistService);
    await dispatch.dispatch();
    expect(await prisma.notification.count({ where: { userId: learner.id } })).toBe(0);
    await prisma.enrollment.update({ where: { id: seat.id }, data: { status: 'CANCELLED' } });
    await Promise.all([dispatch.dispatch(), dispatch.dispatch()]);
    await dispatch.dispatch();
    const notifications = await prisma.notification.findMany({ where: { userId: learner.id } });
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      data: { kind: 'bootcamp_waitlist', slug: camp.slug },
      browserPushDueAt: expect.any(Date),
    });
    const status = await http().get(path).set('Authorization', auth(learner.id)).expect(200);
    expect(unwrap(status.body)).toEqual({ status: 'notified' });
    await http().delete(path).set('Authorization', auth(learner.id)).expect(200);
  });

  it('keeps timestamped notes private, allows editing and removes access after cancellation', async () => {
    const [camp, a, b] = await Promise.all([course(), student(), student()]);
    const [mine, video] = await Promise.all([enrollment(a.id, camp.id), lesson(camp.id), enrollment(b.id, camp.id)]);
    const path = `/api/enrollments/lessons/${video.id}/video-notes`;
    const created = await http().put(path).set('Authorization', auth(a.id)).send({ atSecond: 43, body: '  ملاحظة خاصة  ' }).expect(200);
    const note = unwrap<{ id: string; atSecond: number; body: string }>(created.body);
    expect(note).toMatchObject({ atSecond: 43, body: 'ملاحظة خاصة' });
    const updated = await http().put(path).set('Authorization', auth(a.id)).send({ atSecond: 43, body: '' }).expect(200);
    expect(unwrap(updated.body)).toEqual({ ...note, body: '' });
    await http().delete(`${path}/${note.id}`).set('Authorization', auth(b.id)).expect(200);
    const other = await http().get(path).set('Authorization', auth(b.id)).expect(200);
    expect(unwrap(other.body)).toEqual([]);
    expect(await prisma.lessonVideoNote.count({ where: { id: note.id } })).toBe(1);
    await prisma.enrollment.update({ where: { id: mine.id }, data: { status: 'CANCELLED' } });
    await http().get(path).set('Authorization', auth(a.id)).expect(404);
  });

  it('uses Riyadh dates, counts each learning day once and hides names and non-participants', async () => {
    const [camp, a, b] = await Promise.all([course(), student(), student()]);
    const [en, first, second, third] = await Promise.all([enrollment(a.id, camp.id), lesson(camp.id), lesson(camp.id), lesson(camp.id)]);
    await prisma.lessonProgress.createMany({
      data: [first, second, third].map((item, i) => ({
        lessonId: item.id, enrollmentId: en.id, studentId: a.id, status: 'COMPLETED',
        completedAt: new Date(['2026-10-05T20:59:00Z', '2026-10-05T21:01:00Z', '2026-10-06T03:00:00Z'][i]!),
      })),
    });
    const activity = app.get(LearningActivityService);
    const now = new Date('2026-10-06T18:00:00Z');
    expect(await activity.summary(a.id, now)).toMatchObject({ current: 2, longest: 2, myRank: null, leaders: [] });
    await http().put('/api/learning-activity/leaderboard').set('Authorization', auth(a.id)).send({ optedIn: true }).expect(200);
    const summary = await activity.summary(b.id, now);
    expect(summary.leaders).toEqual([{ alias: expect.stringMatching(/^متعلّم [0-9A-F]{10}$/), days: 2, rank: 1, mine: false }]);
    expect(JSON.stringify(summary)).not.toContain(a.id);
    expect(JSON.stringify(summary)).not.toContain(a.fullName);
    await activity.setOptIn(a.id, false);
    expect((await activity.summary(b.id, now)).leaders).toEqual([]);
  });

  it('counts confirmed lab activity and a return to a different lab on a later Riyadh day', async () => {
    const [camp, learner, other, reviewer] = await Promise.all([course(), student(), student(), student('ADMIN')]);
    const joined = new Date('2026-11-24T08:00:00Z');
    const passed = new Date('2026-11-24T20:58:00Z');
    const later = new Date('2026-11-24T21:05:00Z');
    const now = new Date('2026-11-25T12:00:00Z');
    await prisma.enrollment.createMany({ data: [learner.id, other.id].map((studentId) => ({
      studentId, courseId: camp.id, enrolledAt: joined,
    })) });
    const liveLab = await prisma.networkLiveLab.create({ data: {
      title: 'مختبر', description: 'مختبر الاختبار', courseId: camp.id, createdById: reviewer.id,
    } });
    await prisma.networkLiveAttempt.createMany({ data: [
      { userId: learner.id, firstPassedAt: passed },
      { userId: other.id, firstPassedAt: later, preview: true },
    ].map((row) => ({ ...row, labId: liveLab.id, createdAt: joined, expiresAt: now, state: 'stopped' })) });
    const simulation = {
      userId: learner.id, courseId: camp.id, scenarioId: 'vlan', payload: {}, createdAt: later,
    };
    await prisma.networkLabAttempt.create({ data: { ...simulation, preview: true } });
    await prisma.networkLiveAttempt.create({ data: {
      userId: learner.id, labId: liveLab.id, createdAt: later, expiresAt: now,
    } });

    const activity = app.get(LearningActivityService);
    expect(await activity.summary(learner.id, now)).toMatchObject({ current: 1, longest: 1 });
    expect(await activity.summary(other.id, now)).toMatchObject({ current: 0, longest: 0 });
    const path = `/api/courses/bootcamps/admin/${camp.id}/funnel/learning?days=7`;
    await http().get(path).set('Authorization', auth(learner.id)).expect(403);
    const response = await http().get(path).set('Authorization', auth(reviewer.id)).expect(200);
    expect(unwrap(response.body)).toMatchObject({ days: 7 });
    const funnel = app.get(BootcampFunnelService);
    expect(await funnel.learning(camp.id, 7, now)).toMatchObject({
      enrolled: 2, attempted: 1, passed: 1, returned: 0,
    });
    await prisma.networkLabAttempt.create({ data: simulation });
    expect(await funnel.learning(camp.id, 7, now)).toMatchObject({
      enrolled: 2, attempted: 1, passed: 1, returned: 1,
    });
  });

  it('publishes only reviewed public project fields and hides the project after certificate revocation', async () => {
    const [camp, learner, reviewer] = await Promise.all([course(), student(), student('ADMIN')]);
    const en = await enrollment(learner.id, camp.id);
    const assignment = await prisma.assignment.create({ data: { courseId: camp.id, title: 'مشروع', kind: 'PROJECT' } });
    const submission = await prisma.assignmentSubmission.create({ data: {
      assignmentId: assignment.id, studentId: learner.id, status: 'GRADED', score: 90, content: 'private draft', feedback: 'private feedback',
    } });
    const path = `/api/alumni-projects/mine/${submission.id}`;
    const draft = { title: 'مشروع تطبيقي', summary: 'وصف اختاره الخريج للنشر في المعرض العام', publicUrl: 'https://example.test/project', credit: 'خريج إترا' };
    await http().put(path).set('Authorization', auth(learner.id)).send(draft).expect(404);
    const cert = await prisma.certificate.create({ data: {
      courseId: camp.id, studentId: learner.id, enrollmentId: en.id, certificateNumber: randomUUID(), verificationCode: randomUUID(),
    } });
    const submitted = await http().put(path).set('Authorization', auth(learner.id)).send(draft).expect(200);
    const moderation = `/api/alumni-projects/admin/${submission.id}`;
    const review = { approved: true, revision: unwrap<{ updatedAt: string }>(submitted.body).updatedAt };
    await http().put(moderation).set('Authorization', auth(learner.id)).send(review).expect(403);
    const before = await http().get('/api/alumni-projects').expect(200);
    expect(unwrap(before.body)).toMatchObject({ items: [] });
    await http().put(moderation).set('Authorization', auth(reviewer.id)).send(review).expect(200);
    const published = await http().get('/api/alumni-projects').expect(200);
    expect(unwrap(published.body)).toMatchObject({ items: [draft] });
    expect(JSON.stringify(published.body)).not.toMatch(/private|certificateId|studentId|score|feedback/);
    await prisma.certificate.update({ where: { id: cert.id }, data: { status: 'REVOKED' } });
    const revoked = await http().get('/api/alumni-projects').expect(200);
    expect(unwrap(revoked.body)).toMatchObject({ items: [] });
  });

  it('checks enrollment before sending redacted text to the tutor and returns only grounded answers', async () => {
    const [camp, enrolled, stranger] = await Promise.all([course(), student(), student()]);
    const evidence = 'الحلقة تكرّر خطوة محددة ما دام الشرط صحيحًا.';
    const page = await lesson(camp.id, 'TEXT', `${evidence} نختبر الشرط قبل كل تكرار حتى يتوقف التنفيذ عند تغيره.`);
    await enrollment(enrolled.id, camp.id);
    const provider = app.get(OpenRouterClient);
    vi.spyOn(provider, 'learningEnabled').mockReturnValue(true);
    const complete = vi.spyOn(provider, 'completeLearning').mockResolvedValue({
      content: JSON.stringify({ answer: 'تفحص الحلقة الشرط قبل إعادة تنفيذ الخطوة.', evidence }),
      toolCalls: [], promptTokens: 100, completionTokens: 40,
    });
    const path = `/api/lessons/${page.id}/tutor`;
    await http().post(path).set('Authorization', auth(stranger.id)).send({ question: 'كيف تعمل الحلقة؟' }).expect(404);
    expect(complete).not.toHaveBeenCalled();
    const result = await http().post(path).set('Authorization', auth(enrolled.id)).send({ question: 'كيف تعمل الحلقة؟ me@example.test' }).expect(201);
    expect(unwrap(result.body)).toMatchObject({ evidence });
    expect(JSON.stringify(complete.mock.calls)).not.toContain('me@example.test');
  });

  it('authorizes playback from current enrollment, signs briefly, and rejects a blocked learner', async () => {
    const [camp, learner, stranger, mentor] = await Promise.all([course(), student(), student(), student('MENTOR')]);
    await enrollment(learner.id, camp.id);
    const session = await prisma.liveSession.create({ data: {
      mentorId: mentor.id, courseId: camp.id, kind: 'GROUP', status: 'COMPLETED', delivery: 'ETRA_LIVE',
      title: 'جلسة مسجلة', startAt: new Date('2026-10-05T18:00:00Z'), endAt: new Date('2026-10-05T19:00:00Z'),
    } });
    const roomName = `etra-classroom-${randomUUID()}`;
    await prisma.liveClassroom.create({ data: { sessionId: session.id, roomName, state: 'ENDED', blockedUserIds: [] } });
    const part = await prisma.liveRecordingSegment.create({ data: {
      sessionId: session.id, roomName, objectKey: `classroom-recordings/${session.id}/part.mp4`, state: 'READY',
    } });
    vi.stubEnv('LIVE_RECORDING_S3_ENDPOINT', 'https://storage.example.test');
    vi.stubEnv('LIVE_RECORDING_S3_BUCKET', 'test-recordings');
    vi.stubEnv('LIVE_RECORDING_S3_ACCESS_KEY', 'test-access-key');
    vi.stubEnv('LIVE_RECORDING_S3_SECRET', 'test-signing-key');
    try {
      const base = `/api/live-classroom/${session.id}/recordings`;
      await http().get(base).set('Authorization', auth(stranger.id)).expect(403);
      const list = await http().get(base).set('Authorization', auth(learner.id)).expect(200);
      expect(unwrap(list.body)).toEqual({ parts: [part.id], pending: false });
      const signed = await http().get(`${base}/${part.id}`).set('Authorization', auth(learner.id)).expect(200);
      expect(signed.headers['cache-control']).toBe('no-store');
      const url = new URL(unwrap<{ url: string }>(signed.body).url);
      expect(url.origin).toBe('https://storage.example.test');
      expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
      await prisma.liveClassroom.update({ where: { sessionId: session.id }, data: { blockedUserIds: [learner.id] } });
      await http().get(`${base}/${part.id}`).set('Authorization', auth(learner.id)).expect(403);
      await prisma.liveClassroom.update({ where: { sessionId: session.id }, data: { blockedUserIds: [] } });
      await prisma.course.update({ where: { id: camp.id }, data: { status: 'ARCHIVED' } });
      await http().get(`${base}/${part.id}`).set('Authorization', auth(learner.id)).expect(404);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('stores browser push consent for only that learner and rejects unsupported destinations', async () => {
    const [a, b] = await Promise.all([student(), student()]);
    const endpoint = 'https://fcm.googleapis.com/fcm/send/demo-test-device';
    const keys = { p256dh: 'A'.repeat(87), auth: 'B'.repeat(22) };
    const path = '/api/notifications/browser-push';
    vi.stubEnv('WEB_PUSH_PUBLIC_KEY', 'A'.repeat(87));
    vi.stubEnv('WEB_PUSH_PRIVATE_KEY', 'B'.repeat(43));
    vi.stubEnv('WEB_PUSH_SUBJECT', 'mailto:dev@example.test');
    try {
      await http().put(path).set('Authorization', auth(a.id)).send({ endpoint: 'https://127.0.0.1/private', keys }).expect(400);
      await http().put(path).set('Authorization', auth(a.id)).send({ endpoint, keys }).expect(200);
      const read = await http().post(`${path}/status`).set('Authorization', auth(a.id)).send({ endpoint }).expect(201);
      expect(unwrap(read.body)).toEqual({ publicKey: 'A'.repeat(87), active: true });
      const other = await http().post(`${path}/status`).set('Authorization', auth(b.id)).send({ endpoint }).expect(201);
      expect(unwrap(other.body)).toMatchObject({ active: false });
      await http().post(`${path}/remove`).set('Authorization', auth(b.id)).send({ endpoint }).expect(201);
      expect(await prisma.browserPushSubscription.count({ where: { userId: a.id, endpoint } })).toBe(1);
      await http().post(`${path}/remove`).set('Authorization', auth(a.id)).send({ endpoint }).expect(201);
      expect(await prisma.browserPushSubscription.count({ where: { endpoint } })).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('queries an ordered course-scoped funnel from the server only for administrators', async () => {
    const [camp, admin, learner] = await Promise.all([course(), student('ADMIN'), student()]);
    const url = `/api/courses/bootcamps/admin/${camp.id}/funnel?days=7`;
    vi.stubEnv('POSTHOG_PROJECT_ID', '12345');
    vi.stubEnv('POSTHOG_QUERY_KEY', 'provider-key-for-test');
    vi.stubEnv('POSTHOG_REGION', 'eu');
    const query = vi.fn().mockResolvedValue(Response.json({ results: [
      { order: 0, count: 18, people: ['must-not-leak'] }, { order: 1, count: 6 }, { order: 2, count: 2 },
    ] }));
    vi.stubGlobal('fetch', query);
    try {
      await http().get(url).set('Authorization', auth(learner.id)).expect(403);
      expect(query).not.toHaveBeenCalled();
      const response = await http().get(url).set('Authorization', auth(admin.id)).expect(200);
      expect(unwrap(response.body)).toMatchObject({ status: 'ready', days: 7, steps: [
        { event: 'course_viewed', count: 18 }, { event: 'checkout_started', count: 6 }, { event: 'purchase_completed', count: 2 },
      ] });
      expect(JSON.stringify(response.body)).not.toMatch(/provider-key|must-not-leak/);
      expect(query.mock.calls[0][0]).toBe('https://eu.posthog.com/api/projects/12345/query/');
      const requestBody = JSON.parse(query.mock.calls[0][1].body);
      expect(requestBody.query.series).toHaveLength(3);
      for (const step of requestBody.query.series) expect(step.properties).toEqual([{ key: 'courseId', value: camp.id, operator: 'exact', type: 'event' }]);
      await http().get(url).set('Authorization', auth(admin.id)).expect(200);
      expect(query).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});
