import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema, TEST_DATABASE_URL, unwrap } from './e2e-setup';
import { auth, publishPackage, publishTrack, seededAccount, setGuidanceEnabled } from './guidance-e2e-helpers';

const describeE2E = hasTestDatabase ? describe : describe.skip;
const DAY = 86_400_000;
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
const HTML = Buffer.from('<!doctype html><html lang="ar"><body><h1>مقدمة الدرس</h1></body></html>');
type Account = { id: string; token: string };

describeE2E('protected guidance teaching assets (PostgreSQL + HTTP)', () => {
  let app: INestApplication, prisma: PrismaService, http: () => request.Agent;
  let admin: Account, learner: Account, unrelated: Account, assignedMentor: Account;
  let trackId: string, versionId: string, oldVersionId: string, packageVersionId: string;
  let enrollmentId: string, grantId: string;
  let sharedId: string, staffId: string, stageId: string, videoId: string, htmlId: string;
  const upload = (actor: Account, visibility = 'LEARNER', milestoneKey?: string, bytes = PDF, name = 'مقدمة.pdf') => {
    let pending = auth(http().post(`/api/guidance/content-versions/${versionId}/assets`), actor.token).field('visibility', visibility);
    if (milestoneKey) pending = pending.field('milestoneKey', milestoneKey);
    return pending.attach('file', bytes, name);
  };
  const download = (actor: Account, assetId: string, enrollment = enrollmentId) => auth(http().get(`/api/guidance/content-assets/${assetId}?enrollmentId=${enrollment}`), actor.token);

  beforeAll(async () => {
    const target = new URL(TEST_DATABASE_URL!);
    if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(target.hostname) || target.pathname !== '/etra_test') throw new Error('Content assets require isolated local etra_test');
    applyTestEnv(); resetTestSchema(); ({ app, prisma } = await createTestApp()); http = () => request(app.getHttpServer());
    admin = await seededAccount(app, prisma, 'asset-admin@guidance.test', 'ADMIN');
    learner = await seededAccount(app, prisma, 'asset-student@guidance.test', 'STUDENT');
    unrelated = await seededAccount(app, prisma, 'asset-unrelated@guidance.test', 'STUDENT');
    assignedMentor = await seededAccount(app, prisma, 'asset-mentor@guidance.test', 'MENTOR');
    await setGuidanceEnabled(http, admin.token, true);
    const initial = await publishTrack(http, admin.token, 'protected-content', ['asset-skill-a', 'asset-skill-b']);
    trackId = initial.trackId; oldVersionId = initial.versionId;
    const version = unwrap<{ id: string }>((await auth(http().post(`/api/guidance/admin/tracks/${trackId}/versions`), admin.token).expect(201)).body);
    versionId = version.id;
    await auth(http().put(`/api/guidance/admin/tracks/${trackId}/launch`), admin.token).send({ launchState: 'PRIVATE', emergencyDisabled: false, reason: 'اختبار محلي خاص للمحتوى المحمي' }).expect(200);
    const pkg = await publishPackage(http, admin.token, 'asset-basic', 'BASIC', 2);
    packageVersionId = (await prisma.guidancePackageVersion.findFirstOrThrow({ where: { packageId: pkg, status: 'PUBLISHED' } })).id;
    await prisma.guidanceMentor.create({ data: { userId: assignedMentor.id, families: ['PROGRAMMING'], maxActive: 5, createdById: admin.id, tracks: { create: { trackId } } } });
  }, 300_000);
  afterAll(async () => { await app?.close(); });

  it('allows exact assigned authors, rejects HTML with a PDF name, and never publishes bytes publicly', async () => {
    const role = await seededAccount(app, prisma, 'asset-other-mentor@guidance.test', 'MENTOR');
    const unauthorized = await upload(role); expect([403, 404]).toContain(unauthorized.status);
    await upload(admin, 'LEARNER', undefined, Buffer.from('<svg onload="alert(1)"/>'), 'innocent.pdf').expect(400);
    sharedId = unwrap<{ id: string }>((await upload(assignedMentor).expect(201)).body).id;
    await upload(assignedMentor, 'LEARNER', undefined, HTML, 'مقدمة.pdf').expect(400);
    const html = unwrap<{ id: string; fileName: string; contentType: string }>(
      (await upload(assignedMentor, 'LEARNER', undefined, HTML, 'مقدمة.htm').expect(201)).body,
    );
    expect(html).toMatchObject({ fileName: 'مقدمة.html', contentType: 'text/html' });
    htmlId = html.id;
    staffId = unwrap<{ id: string }>((await upload(admin, 'STAFF').expect(201)).body).id;
    stageId = unwrap<{ id: string }>((await upload(admin, 'LEARNER', 'm1').expect(201)).body).id;
    const box = (type: string, size: number) => { const b = Buffer.alloc(size); b.writeUInt32BE(size, 0); b.write(type, 4, 'latin1'); return b; };
    const ftyp = box('ftyp', 24); ftyp.write('mp42', 8);
    // A header without movie metadata/media data is not a playable video.
    await upload(admin, 'LEARNER', undefined, ftyp, 'header-only.mp4').expect(400);
    const video = Buffer.concat([ftyp, box('moov', 16), box('mdat', 64)]);
    videoId = unwrap<{ id: string }>((await upload(admin, 'LEARNER', undefined, video, 'video.mp4').expect(201)).body).id;
    const publicRead = await http().get(`/api/guidance/content-assets/${sharedId}`); expect([401, 404]).toContain(publicRead.status);
  });

  it('freezes content on publication and student sees only their frozen version and unlocked stage', async () => {
    for (const action of ['SUBMIT', 'APPROVE', 'PUBLISH']) await auth(http().post(`/api/guidance/admin/versions/${versionId}/transition`), admin.token).send({ action }).expect(200);
    await upload(admin).expect(409);
    const grant = unwrap<{ id: string; enrollmentId: string }>((await auth(http().post('/api/guidance/admin/access-grants'), admin.token).send({ userId: learner.id, trackId, packageVersionId, requestKey: randomUUID(), startsAt: new Date(Date.now() - DAY).toISOString(), endsAt: new Date(Date.now() + DAY).toISOString(), reason: 'INTERNAL_TEST protected assets' }).expect(201)).body);
    enrollmentId = grant.enrollmentId; grantId = grant.id;
    const list = unwrap<{ id: string }[]>((await auth(http().get(`/api/guidance/enrollments/${enrollmentId}/content-assets`), learner.token).expect(200)).body);
    expect(list.map(asset => asset.id).sort()).toEqual([sharedId, videoId, htmlId].sort());
    await download(learner, staffId).expect(404);
    await download(learner, stageId).expect(404);
    await download(unrelated, sharedId).expect(404);
    const stage = await prisma.guidanceMilestone.findFirstOrThrow({ where: { versionId, key: 'm1' } });
    await prisma.guidanceMilestoneProgress.create({ data: { enrollmentId, milestoneId: stage.id, position: 1, status: 'AVAILABLE' } });
    const response = await download(learner, stageId).expect(200);
    expect(response.headers['cache-control']).toContain('no-store'); expect(response.headers['content-type']).toContain('application/pdf');
    expect(response.headers['content-disposition']).toContain('attachment'); expect(response.headers['content-security-policy']).toContain('sandbox');
    await download(learner, videoId).expect('content-type', /video\/mp4/).expect(200);
    const html = await download(learner, htmlId).expect('content-type', /application\/octet-stream/).expect(200);
    expect(html.headers['content-disposition']).toContain('attachment');
    expect(html.headers['x-content-type-options']).toBe('nosniff');
    expect(html.body).toEqual(HTML);
    await download(unrelated, htmlId).expect(404);
    // A granted learner cannot silently move to another content version at all.
    await expect(prisma.guidanceEnrollment.update({ where: { id: enrollmentId }, data: { trackVersionId: oldVersionId } })).rejects.toThrow();
    const historical = await prisma.guidanceEnrollment.create({ data: { userId: unrelated.id, trackId, trackVersionId: oldVersionId,
      packageId: (await prisma.guidancePackageVersion.findUniqueOrThrow({ where: { id: packageVersionId } })).packageId,
      packageVersionId, status: 'ACTIVE', paidAt: new Date(), startsAt: new Date(Date.now() - DAY), endsAt: new Date(Date.now() + DAY), entitlementSnapshot: [] } });
    await download(unrelated, sharedId, historical.id).expect(404);
  });

  it('clones protected assets into the next draft without changing the learner frozen content version', async () => {
    const next = unwrap<{ id: string }>((await auth(http().post(`/api/guidance/admin/tracks/${trackId}/versions`), admin.token).expect(201)).body);
    const assets = unwrap<{ id: string; sha256: string; milestoneKey: string | null; visibility: string }[]>((await auth(http().get(`/api/guidance/content-versions/${next.id}/assets`), admin.token).expect(200)).body);
    expect(assets).toHaveLength(5);
    expect(assets.some(asset => [sharedId, staffId, stageId, videoId, htmlId].includes(asset.id))).toBe(false);
    expect(assets.some(asset => asset.milestoneKey === 'm1')).toBe(true);
    expect(assets.some(asset => asset.visibility === 'STAFF')).toBe(true);
    expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: enrollmentId } })).trackVersionId).toBe(versionId);
    await download(learner, assets[0]!.id).expect(404);
  });

  it('rechecks live access after revocation, preserves bytes and history, and grants no revoked grace', async () => {
    await download(learner, sharedId).expect(200);
    await auth(http().post(`/api/guidance/admin/access-grants/${grantId}/revoke`), admin.token).send({ reason: 'إنهاء تجربة محلية للتحقق من الإلغاء الفوري' }).expect(201);
    await download(learner, sharedId).expect(404);
    await auth(http().get(`/api/guidance/enrollments/${enrollmentId}/content-assets`), learner.token).expect(404);
    expect(await prisma.guidanceContentAsset.count({ where: { versionId } })).toBe(5);
    expect(await prisma.guidanceEnrollment.count({ where: { id: enrollmentId } })).toBe(1);
  });
});
