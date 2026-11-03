import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  BOOTSTRAP_TOKEN, applyTestEnv, captureOtpCodes, createTestApp,
  hasTestDatabase, registerAndVerify, resetTestSchema, unwrap,
} from './e2e-setup';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { VIDEO_OBJECT_STORE, type VideoObjectStore } from '../src/modules/lesson-videos/storage/video-object-store';

// Real Nest routes, guards, validation and PostgreSQL transactions; only the
// external S3 boundary is mocked. FFmpeg itself is covered by its integration suite.
const describeE2E = hasTestDatabase ? describe : describe.skip;
const SIZE = 1024;
const MP4_HEADER = Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex');

describeE2E('CranL video HTTP authorization and recovery', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let store: VideoObjectStore;
  let http: () => request.Agent;
  let mentor = '';
  let outsider = '';
  let student = '';
  let admin = '';
  let moduleId = '';
  let mentorId = '';
  let courseId = '';
  let lessonOrder = 0;
  const objects = new Map<string, Buffer>();
  const previousEnv = Object.fromEntries([
    'VIDEO_STORAGE_PROVIDER', 'VIDEO_PROCESSING_MODE',
  ].map((key) => [key, process.env[key]]));
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    applyTestEnv();
    process.env.VIDEO_STORAGE_PROVIDER = 'cranl_s3';
    process.env.VIDEO_PROCESSING_MODE = 'hls';
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    store = app.get<VideoObjectStore>(VIDEO_OBJECT_STORE);
    vi.spyOn(store, 'isConfigured', 'get').mockReturnValue(true);
    vi.spyOn(store, 'createMultipart').mockImplementation(async () => randomUUID());
    vi.spyOn(store, 'presignPart').mockResolvedValue('https://s3.example.test/part?signature=test');
    vi.spyOn(store, 'listParts').mockResolvedValue([{ partNumber: 1, size: SIZE, etag: 'part-etag' }]);
    vi.spyOn(store, 'completeMultipart').mockResolvedValue();
    vi.spyOn(store, 'abortMultipart').mockResolvedValue();
    vi.spyOn(store, 'deletePrefix').mockResolvedValue(1);
    vi.spyOn(store, 'head').mockImplementation(async (key) => ({
      contentLength: objects.get(key)?.length ?? SIZE,
      contentType: objects.has(key) ? 'image/png' : 'video/mp4',
    }));
    vi.spyOn(store, 'readRange').mockResolvedValue(MP4_HEADER);
    vi.spyOn(store, 'presignGet').mockImplementation(async (key) => `https://s3.example.test/${key}?signature=test`);
    vi.spyOn(store, 'presignPut').mockImplementation(async (key) => `https://s3.example.test/${key}?signature=test`);
    vi.spyOn(store, 'readStream').mockImplementation(async (key) => Readable.from([objects.get(key) ?? Buffer.alloc(0)]));
    vi.spyOn(store, 'put').mockImplementation(async (key, body) => {
      if (!Buffer.isBuffer(body)) throw new Error('Expected bounded thumbnail buffer');
      objects.set(key, body);
    });
    vi.spyOn(store, 'readText').mockImplementation(async (key) => key.endsWith('master.m3u8')
      ? '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\n360p/index.m3u8\n'
      : '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:6,\nseg_00000.m4s\n#EXT-X-ENDLIST\n');

    const codes = await captureOtpCodes(app);
    const bootstrap = await http().post('/api/auth/bootstrap-admin').send({
      token: BOOTSTRAP_TOKEN, fullName: 'CranL owner', email: 'cranl-owner@etra.test', password: 'OwnerPass123',
    }).expect(201);
    admin = unwrap<{ accessToken: string }>(bootstrap.body).accessToken;
    mentor = await registerAndVerify(http, codes, {
      fullName: 'CranL mentor', email: 'cranl-mentor@etra.test', password: 'MentorPass123',
    });
    mentorId = (await prisma.user.update({
      where: { email: 'cranl-mentor@etra.test' }, data: { role: 'MENTOR' },
    })).id;
    outsider = await registerAndVerify(http, codes, {
      fullName: 'Other mentor', email: 'cranl-outsider@etra.test', password: 'MentorPass123',
    });
    await prisma.user.update({ where: { email: 'cranl-outsider@etra.test' }, data: { role: 'MENTOR' } });
    student = await registerAndVerify(http, codes, {
      fullName: 'CranL student', email: 'cranl-student@etra.test', password: 'StudentPass123',
    });
    const studentRow = await prisma.user.findUniqueOrThrow({ where: { email: 'cranl-student@etra.test' } });
    const category = await prisma.category.create({ data: { name: 'Video HTTP', slug: 'video-http' } });
    const course = await prisma.course.create({ data: {
      title: 'Video HTTP course', slug: 'video-http-course', description: 'Test', price: 100,
      isFree: false, status: 'PUBLISHED', kind: 'BOOTCAMP', categoryId: category.id,
      mentorId, createdById: mentorId,
    } });
    courseId = course.id;
    moduleId = (await prisma.module.create({ data: { courseId, title: 'Videos', order: 0 } })).id;
    await prisma.enrollment.create({ data: { studentId: studentRow.id, courseId, status: 'ACTIVE' } });
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    vi.restoreAllMocks();
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  async function newLesson() {
    return prisma.lesson.create({ data: { moduleId, title: 'Recorded lesson', type: 'VIDEO', order: lessonOrder++ } });
  }

  async function newUpload(lessonId: string, clientRequestId = randomUUID()) {
    const body = { lessonId, fileName: 'درس.mp4', sizeBytes: SIZE, clientRequestId };
    const response = await http().post('/api/lesson-videos/upload').set(auth(mentor)).send(body).expect(201);
    return { ...unwrap<{ uploadId: string; provider: string }>(response.body), body };
  }

  it('rejects unauthenticated callers, students and an unrelated mentor before opening storage', async () => {
    const lesson = await newLesson();
    const body = { lessonId: lesson.id, fileName: 'lesson.mp4', sizeBytes: SIZE };
    const before = vi.mocked(store.createMultipart).mock.calls.length;
    await http().post('/api/lesson-videos/upload').send(body).expect(401);
    await http().post('/api/lesson-videos/upload').set(auth(student)).send(body).expect(403);
    await http().post('/api/lesson-videos/upload').set(auth(outsider)).send(body).expect(403);
    expect(vi.mocked(store.createMultipart).mock.calls).toHaveLength(before);
  });

  it('validates upload and part payloads, deduplicates requests, and prevents cross-user part/completion access', async () => {
    const lesson = await newLesson();
    await http().post('/api/lesson-videos/upload').set(auth(mentor))
      .send({ lessonId: 'not-a-uuid', fileName: 'lesson.mp4', sizeBytes: -1 }).expect(400);
    const ticket = await newUpload(lesson.id);
    expect(ticket.provider).toBe('CRANL');
    const duplicate = await http().post('/api/lesson-videos/upload').set(auth(mentor)).send(ticket.body).expect(201);
    expect(unwrap<{ uploadId: string }>(duplicate.body).uploadId).toBe(ticket.uploadId);
    expect(await prisma.lessonVideoUpload.count({ where: { clientRequestId: ticket.body.clientRequestId } })).toBe(1);
    await http().post(`/api/lesson-videos/${ticket.uploadId}/parts`).set(auth(mentor)).send({ partNumbers: [0] }).expect(400);
    await http().post(`/api/lesson-videos/${ticket.uploadId}/parts`).set(auth(outsider)).send({ partNumbers: [1] }).expect(404);
    await http().get(`/api/lesson-videos/${ticket.uploadId}/parts`).set(auth(outsider)).expect(404);
    await http().post(`/api/lesson-videos/${ticket.uploadId}/complete`).set(auth(outsider)).send({}).expect(404);
    const parts = await http().post(`/api/lesson-videos/${ticket.uploadId}/parts`).set(auth(mentor)).send({ partNumbers: [1] }).expect(200);
    expect(unwrap<{ parts: unknown[] }>(parts.body).parts).toHaveLength(1);
    await http().delete(`/api/lesson-videos/${ticket.uploadId}`).set(auth(mentor)).expect(200);
  });

  it('recovers completion after storage fails following multipart completion, without completing parts twice', async () => {
    const lesson = await newLesson();
    const ticket = await newUpload(lesson.id);
    const before = vi.mocked(store.completeMultipart).mock.calls.length;
    vi.mocked(store.head).mockRejectedValueOnce(new Error('transient S3 outage'));
    await http().post(`/api/lesson-videos/${ticket.uploadId}/complete`).set(auth(mentor)).send({}).expect(503);
    expect((await prisma.lessonVideoUpload.findUniqueOrThrow({ where: { id: ticket.uploadId } })).processingStatus).toBe('UPLOADED');
    const retry = await http().post(`/api/lesson-videos/${ticket.uploadId}/complete`).set(auth(mentor)).send({}).expect(200);
    expect(unwrap<{ processingStatus: string }>(retry.body).processingStatus).toBe('QUEUED');
    expect(vi.mocked(store.completeMultipart).mock.calls).toHaveLength(before + 1);
    await http().post(`/api/lesson-videos/${ticket.uploadId}/complete`).set(auth(mentor)).send({}).expect(200);
    expect(vi.mocked(store.completeMultipart).mock.calls).toHaveLength(before + 1);
  });

  it('withholds playback until review, permits an enrolled student afterwards, and revokes existing manifests with access', async () => {
    const lesson = await newLesson();
    const ticket = await newUpload(lesson.id);
    await http().post(`/api/lesson-videos/${ticket.uploadId}/complete`).set(auth(mentor)).send({}).expect(200);
    await http().post('/api/lesson-videos/playback-session').set(auth(student)).send({ lessonId: lesson.id }).expect(404);
    await http().post(`/api/lesson-videos/admin/${ticket.uploadId}/approve`).set(auth(admin)).send({}).expect(409);
    // Simulate a successfully validated worker result; this test isolates HTTP access policy.
    await prisma.lessonVideoUpload.update({ where: { id: ticket.uploadId }, data: {
      processingStatus: 'READY', playbackFormat: 'hls', durationSeconds: 12,
      manifestKey: `videos/${ticket.uploadId}/hls/master.m3u8`,
      renditions: [{ name: '360p', width: 640, height: 360, bandwidth: 800000 }],
    } });
    await http().post(`/api/lesson-videos/admin/${ticket.uploadId}/approve`).set(auth(mentor)).send({}).expect(403);
    await http().post(`/api/lesson-videos/admin/${ticket.uploadId}/approve`).set(auth(admin)).send({}).expect(200);
    await http().post('/api/lesson-videos/playback-session').set(auth(outsider)).send({ lessonId: lesson.id }).expect(403);
    const response = await http().post('/api/lesson-videos/playback-session').set(auth(student)).send({ lessonId: lesson.id }).expect(200);
    const session = unwrap<{ src: string; format: string }>(response.body);
    expect(session.format).toBe('hls');
    const master = await http().get(`/api${session.src}`).expect(200);
    expect(master.text).toContain('360p/index.m3u8');
    const variant = await http().get(`/api${session.src.replace('master.m3u8', '360p/index.m3u8')}`).expect(200);
    expect(variant.text).toContain('https://s3.example.test/');
    expect(variant.text).toContain('signature=test');
    await prisma.enrollment.updateMany({ where: { courseId }, data: { status: 'CANCELLED' } });
    await http().get(`/api${session.src}`).expect(403);
    await http().post('/api/lesson-videos/playback-session').set(auth(student)).send({ lessonId: lesson.id }).expect(403);
    await prisma.enrollment.updateMany({ where: { courseId }, data: { status: 'ACTIVE' } });
  });

  it('protects custom thumbnails by ownership and validates then normalizes a real image', async () => {
    const lesson = await newLesson();
    const ticket = await newUpload(lesson.id);
    await http().post(`/api/lesson-videos/${ticket.uploadId}/complete`).set(auth(mentor)).send({}).expect(200);
    await prisma.lessonVideoUpload.update({ where: { id: ticket.uploadId }, data: { processingStatus: 'READY' } });
    const path = `/api/lesson-videos/${ticket.uploadId}/thumbnail`;
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#164080' } }).png().toBuffer();
    const body = { contentType: 'image/png', sizeBytes: png.length };
    await http().post(`${path}/upload`).send(body).expect(401);
    await http().post(`${path}/upload`).set(auth(student)).send(body).expect(403);
    await http().post(`${path}/upload`).set(auth(outsider)).send(body).expect(404);
    await http().post(`${path}/upload`).set(auth(mentor)).send({ contentType: 'image/svg+xml', sizeBytes: 128 }).expect(400);
    const response = await http().post(`${path}/upload`).set(auth(mentor)).send(body).expect(200);
    const imageTicket = unwrap<{ token: string; uploadUrl: string }>(response.body);
    objects.set(`videos/${ticket.uploadId}/thumbnail-pending`, png);
    await http().post(`${path}/finalize`).set(auth(outsider)).send({ token: imageTicket.token }).expect(400);
    await http().post(`${path}/finalize`).set(auth(mentor)).send({ token: `${imageTicket.token}x` }).expect(400);
    await http().post(`${path}/finalize`).set(auth(mentor)).send({ token: imageTicket.token }).expect(200);
    const upload = await prisma.lessonVideoUpload.findUniqueOrThrow({ where: { id: ticket.uploadId } });
    expect(upload.thumbnailKey).toMatch(new RegExp(`^videos/${ticket.uploadId}/thumbnails/custom-.*\\.jpg$`));
    const normalized = objects.get(upload.thumbnailKey!);
    expect(normalized).toBeDefined();
    expect((await sharp(normalized!).metadata()).format).toBe('jpeg');
    await http().post(`${path}/finalize`).set(auth(mentor)).send({ token: imageTicket.token }).expect(200);
  });
});
