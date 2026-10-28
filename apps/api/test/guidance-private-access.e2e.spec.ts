import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema, unwrap } from './e2e-setup';
import { auth, publishPackage, publishTrack, seededAccount, setGuidanceEnabled } from './guidance-e2e-helpers';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { RealtimeGateway } from '../src/modules/realtime/realtime.gateway';

const suite = hasTestDatabase ? describe : describe.skip;
suite('private Guidance object and file authorization (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: { id: string; token: string };
  let learner: { id: string; token: string };
  let trackId: string;
  let enrollmentId: string;
  let grantId: string;
  let fileId: string;
  const http = () => request(app.getHttpServer());
  beforeAll(async () => {
    applyTestEnv(); resetTestSchema();
    ({ app, prisma } = await createTestApp());
    admin = await seededAccount(app, prisma, 'private-access-admin@guidance.test', 'ADMIN', 'إدارة اختبار الوصول');
    learner = await seededAccount(app, prisma, 'private-access-student@guidance.test', 'STUDENT', 'طالب اختبار الوصول');
    await setGuidanceEnabled(http, admin.token, true);
    ({ trackId } = await publishTrack(http, admin.token, 'private-access-track', ['access-one', 'access-two']));
    const packageId = await publishPackage(http, admin.token, 'private-access-package', 'BASIC', 2);
    const packageVersionId = (await prisma.guidancePackageVersion.findFirstOrThrow({ where: { packageId, status: 'PUBLISHED' } })).id;
    await auth(http().put(`/api/guidance/admin/tracks/${trackId}/launch`), admin.token).send({ launchState: 'PRIVATE', emergencyDisabled: false, reason: 'تجربة محلية لحدود الوصول' }).expect(200);
    const response = await auth(http().post('/api/guidance/admin/access-grants'), admin.token).send({ userId: learner.id, trackId, packageVersionId, startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 86_400_000).toISOString(), requestKey: randomUUID(), reason: 'INTERNAL_TEST isolated object access' }).expect(201);
    ({ id: grantId, enrollmentId } = unwrap<{ id: string; enrollmentId: string }>(response.body));
    fileId = randomUUID();
    await prisma.guidanceEvidenceFile.create({ data: { id: fileId, enrollmentId, uploadedById: learner.id, fileName: 'private.pdf', contentType: 'application/pdf', size: 9, sha256: 'a'.repeat(64), data: Buffer.from('%PDF-test') } });
  }, 300_000);
  afterAll(async () => { await app?.close(); });

  it('returns actor-specific availability and rejects unverified optional bearer', async () => {
    expect(unwrap<{ available: boolean }>((await http().get('/api/guidance-availability').expect(200)).body).available).toBe(false);
    expect(unwrap<{ available: boolean }>((await auth(http().get('/api/guidance-availability'), learner.token).expect(200)).body).available).toBe(true);
    await auth(http().get('/api/guidance-availability'), 'unverified-token').expect(401);
  });
  it('serves the owner protected evidence without public caching', async () => {
    const response = await auth(http().get(`/api/guidance/evidence-files/${fileId}`), learner.token).expect(200);
    expect(response.headers['cache-control']).toContain('no-store');
    expect(response.headers['content-disposition']).toContain('attachment');
  });
  it('stops network studio access to an emergency-disabled track even when another assigned track remains visible', async () => {
    const mentor = await seededAccount(app, prisma, 'private-network-mentor@guidance.test', 'MENTOR');
    const tracks = await Promise.all(['a', 'b'].map(suffix => prisma.guidanceTrack.create({ data: {
      slug: `private-network-${suffix}`, title: 'مسار شبكة اختبار صلاحيات', family: 'NETWORKS', launchState: 'PRIVATE',
    } })));
    await prisma.networkLabAssignment.createMany({ data: tracks.map(track => ({ trackId: track.id, mentorId: mentor.id, assignedById: admin.id })) });
    const lab = await prisma.networkLabDefinition.create({ data: { trackId: tracks[0].id, createdById: admin.id, title: 'لاب اختبار التفويض', draft: {} } });
    await auth(http().get(`/api/network-labs/studio/labs/${lab.id}`), mentor.token).expect(200);
    await prisma.guidanceTrack.update({ where: { id: tracks[0].id }, data: { emergencyDisabled: true, emergencyReason: 'اختبار منع الوصول أثناء الإيقاف الطارئ' } });
    await auth(http().get(`/api/network-labs/studio/labs/${lab.id}`), mentor.token).expect(404);
    await auth(http().put(`/api/network-labs/studio/labs/${lab.id}`), mentor.token).send({ revision: 0, definition: {} }).expect(404);
    const visible = unwrap<{ tracks: { id: string }[] }>((await auth(http().get('/api/network-labs/studio/access'), mentor.token).expect(200)).body);
    expect(visible.tracks.map(track => track.id)).toEqual([tracks[1].id]);
    expect((await prisma.networkLabDefinition.findUniqueOrThrow({ where: { id: lab.id } })).revision).toBe(0);
  });

  it('revocation blocks existing file URLs and exact enrollment immediately while preserving stored work', async () => {
    const notifications = app.get(NotificationsService);
    const ordinary = await notifications.create({ userId: learner.id, type: 'SYSTEM', title: 'إشعار المنصة العام', message: 'يبقى هذا الإشعار متاحاً', dedupeKey: `ordinary:${randomUUID()}` });
    const scoped = await notifications.create({ userId: learner.id, type: 'SYSTEM', title: 'مراجعة خاصة', message: 'تفاصيل خاصة بالمسار', dedupeKey: `guidance-private:${randomUUID()}`, data: { enrollmentId } });
    const legacy = await prisma.notification.create({ data: { userId: learner.id, type: 'SYSTEM', title: 'تسليم لاب قديم', message: 'سياق خاص غير مرتبط لا يصبح إشعاراً عاماً', dedupeKey: `lab-submitted:${randomUUID()}`, data: { attemptId: randomUUID() } } });
    expect((await notifications.listForUser(learner.id)).items.map(row => row.id)).toContain(scoped.id);
    expect((await notifications.listForUser(learner.id)).items.map(row => row.id)).not.toContain(legacy.id);
    await auth(http().post(`/api/guidance/admin/access-grants/${grantId}/revoke`), admin.token).send({ reason: 'انتهاء اختبار السحب الفوري' }).expect(201);
    await auth(http().get(`/api/guidance/evidence-files/${fileId}`), learner.token).expect(404);
    await auth(http().get(`/api/guidance/evidence-files/%${fileId.charCodeAt(0).toString(16)}${fileId.slice(1)}`), learner.token).expect(404);
    await auth(http().get(`/api/Guidance/Evidence-Files/${fileId.toUpperCase()}`), learner.token).expect(404);
    await auth(http().get(`/api/guidance/enrollments/${enrollmentId}/journey`), learner.token).expect(404);
    expect(await prisma.guidanceEvidenceFile.count({ where: { id: fileId } })).toBe(1);
    expect(await prisma.payment.count({ where: { userId: learner.id } })).toBe(0);
    const page = await notifications.listForUser(learner.id);
    expect(page.items.map(row => row.id)).toContain(ordinary.id);
    expect(page.items.map(row => row.id)).not.toContain(scoped.id);
    expect(page.items.map(row => row.id)).not.toContain(legacy.id);
    expect(page.total).toBe(page.items.length);
    expect((await notifications.unreadCount(learner.id)).count).toBe(page.items.filter(row => !row.isRead).length);
    const emit = vi.spyOn(app.get(RealtimeGateway), 'emitToUser');
    await notifications.create({ userId: learner.id, type: 'SYSTEM', title: 'حدث متأخر', message: 'لا ينبغي بثه بعد السحب', dedupeKey: `guidance-private:${randomUUID()}`, data: { enrollmentId } });
    await notifications.create({ userId: learner.id, type: 'SYSTEM', title: 'حدث لاب قديم متأخر', message: 'لا ينبغي بثه بعد السحب', dedupeKey: `lab-submitted:${randomUUID()}`, data: { attemptId: randomUUID() } });
    expect(emit).not.toHaveBeenCalled();
    emit.mockRestore();
  });
});
