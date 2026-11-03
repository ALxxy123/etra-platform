import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { CourseAccessService } from '../../courses/course-access.service';
import { LessonVideoPlaybackService } from '../playback/lesson-video-playback.service';
import { FsVideoStore } from '../storage/fs-video-store';
import { CranlUploadsService } from '../upload/cranl-uploads.service';
import { ffmpegBinaries } from './ffmpeg';
import * as queue from './job-queue';
import { transcodeUpload } from './transcode';

/**
 * الطابور على PostgreSQL حقيقي — قاعدة اختبار مُهاجَرة، بلا إعادة بناء مخطط.
 *
 * يُشغَّل بـ`VIDEO_DB_TEST_URL` على قاعدة اختبار (لا الإنتاج ولا قاعدة التطوير):
 * ينشئ بياناته بمعرّفات عشوائية ويحذفها في النهاية. ويقيس ما لا تقيسه
 * المحاكاة: `SKIP LOCKED` بين عاملين متزامنين، وانتهاء الإجارة، والحاجز الذي
 * يمنع عاملاً متأخّراً من الكتابة فوق نتيجة غيره — ثم الرحلة كاملة: ترميز
 * FFmpeg حقيقي، واعتماد، وجلسة طالب، وقوائم HLS موقّعة.
 */
const url = process.env.VIDEO_DB_TEST_URL?.trim();
const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0;
if (process.env.REQUIRE_VIDEO_FFMPEG === '1' && !hasFfmpeg) {
  throw new Error('REQUIRE_VIDEO_FFMPEG=1 requires working FFmpeg for the complete video journey.');
}
const run = url ? describe : describe.skip;

run('طابور الترميز على PostgreSQL', () => {
  let prisma: PrismaService;
  const tag = randomUUID().slice(0, 8);
  const ids = { mentor: '', student: '', outsider: '', admin: '', course: '', module: '', lesson: '' };
  const uploads: string[] = [];

  async function upload(overrides: Record<string, unknown> = {}) {
    const id = randomUUID();
    uploads.push(id);
    await prisma.lessonVideoUpload.create({
      data: {
        id,
        provider: 'CRANL',
        lessonId: ids.lesson,
        uploadedById: ids.mentor,
        fileName: 'درس.mp4',
        status: 'PENDING',
        processingStatus: 'QUEUED',
        nextAttemptAt: new Date(Date.now() - 1000),
        originalKey: `videos/${id}/original`,
        sizeMb: 1,
        ...overrides,
      },
    });
    return id;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.DB_POOL_MAX = '6';
    prisma = new PrismaService();
    await prisma.$connect();
    const user = (role: string, name: string) =>
      prisma.user.create({
        data: { email: `${name}-${tag}@etra.test`, fullName: name, role: role as never, status: 'ACTIVE' },
      });
    ids.mentor = (await user('MENTOR', 'mentor')).id;
    ids.student = (await user('STUDENT', 'student')).id;
    ids.outsider = (await user('STUDENT', 'outsider')).id;
    ids.admin = (await user('ADMIN', 'admin')).id;
    const course = await prisma.course.create({
      data: { title: 'معسكر اختبار', slug: `queue-${tag}`, mentorId: ids.mentor, status: 'PUBLISHED' },
    });
    ids.course = course.id;
    ids.module = (await prisma.module.create({ data: { courseId: course.id, title: 'وحدة' } })).id;
    ids.lesson = (
      await prisma.lesson.create({ data: { moduleId: ids.module, title: 'درس مرفوع' } })
    ).id;
    await prisma.enrollment.create({
      data: { studentId: ids.student, courseId: course.id, status: 'ACTIVE' } as never,
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.lesson.updateMany({ where: { id: ids.lesson }, data: { videoUploadId: null } });
    await prisma.lessonVideoUpload.deleteMany({ where: { id: { in: uploads } } });
    await prisma.enrollment.deleteMany({ where: { courseId: ids.course } });
    await prisma.lesson.deleteMany({ where: { moduleId: ids.module } });
    await prisma.module.deleteMany({ where: { id: ids.module } });
    await prisma.course.deleteMany({ where: { id: ids.course } });
    await prisma.user.deleteMany({
      where: { id: { in: [ids.mentor, ids.student, ids.outsider, ids.admin] } },
    });
    await prisma.$disconnect();
  });

  it('عاملان متزامنان لا يسحبان المهمة نفسها (SKIP LOCKED)', async () => {
    await prisma.lessonVideoUpload.updateMany({
      where: { processingStatus: 'QUEUED', provider: 'CRANL', id: { notIn: uploads } },
      data: { nextAttemptAt: new Date(Date.now() + 3_600_000) },
    });
    const a = await upload();
    const b = await upload();
    const [first, second, third] = await Promise.all([
      queue.claimNextJob(prisma, 'worker-a'),
      queue.claimNextJob(prisma, 'worker-b'),
      queue.claimNextJob(prisma, 'worker-c'),
    ]);
    const claimed = [first, second, third].filter(Boolean).map((job) => job!.id);
    expect(new Set(claimed).size).toBe(claimed.length);
    expect(claimed.sort()).toEqual([a, b].sort());
    const rows = await prisma.lessonVideoUpload.findMany({ where: { id: { in: [a, b] } } });
    for (const row of rows) {
      expect(row.processingStatus).toBe('PROCESSING');
      expect(row.processingAttempts).toBe(1);
    }
    expect(await prisma.videoProcessingAttempt.count({ where: { uploadId: { in: [a, b] } } })).toBe(2);
    // ننظّف كي لا تؤثّر على ما بعدها.
    await prisma.lessonVideoUpload.updateMany({
      where: { id: { in: [a, b] } },
      data: { status: 'REJECTED', processingStatus: 'FAILED', leaseOwner: null },
    });
  });

  it('إجارة منتهية (عامل مات) تعود للطابور، والعامل المتأخّر لا يكتب فوقها', async () => {
    const id = await upload();
    const stale = await queue.claimNextJob(prisma, 'worker-dead');
    expect(stale?.id).toBe(id);
    expect(await queue.claimNextJob(prisma, 'worker-new')).toBeNull();
    await prisma.lessonVideoUpload.update({
      where: { id },
      data: { leaseExpiresAt: new Date(Date.now() - 1000) },
    });
    const fresh = await queue.claimNextJob(prisma, 'worker-new');
    expect(fresh).toMatchObject({ id, attempt: 2 });
    const attempts = await prisma.videoProcessingAttempt.findMany({
      where: { uploadId: id },
      orderBy: { attempt: 'asc' },
    });
    expect(attempts.map((a) => [a.attempt, a.outcome])).toEqual([
      [1, 'ABANDONED'],
      [2, 'RUNNING'],
    ]);
    expect(await queue.renewLease(prisma, id, 'worker-dead')).toBe(false);
    const result = {
      durationSeconds: 3,
      renditions: [],
      sourceMeta: {},
      manifestKey: 'x',
      thumbnailKey: null,
      outputSizeMb: 1,
    };
    expect(await queue.completeJob(prisma, stale!, 'worker-dead', result, Date.now())).toBe(false);
    expect(await queue.completeJob(prisma, fresh!, 'worker-new', result, Date.now())).toBe(true);
    const row = await prisma.lessonVideoUpload.findUniqueOrThrow({ where: { id } });
    expect(row.processingStatus).toBe('READY');
    expect(row.leaseOwner).toBeNull();
  });

  it('فشل عابر يُعاد بتأخير، والدائم أو بعد آخر محاولة يُعلَن فشلاً', async () => {
    const id = await upload();
    const job = await queue.claimNextJob(prisma, 'worker-x');
    expect(
      await queue.failJob(prisma, job!, 'worker-x', { code: 'STORAGE', message: 'down', permanent: false }, 3, Date.now()),
    ).toBe('retry');
    let row = await prisma.lessonVideoUpload.findUniqueOrThrow({ where: { id } });
    expect(row.processingStatus).toBe('QUEUED');
    expect(row.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now() + 30_000);
    // قبل موعده لا يُسحب.
    expect(await queue.claimNextJob(prisma, 'worker-x')).toBeNull();
    await prisma.lessonVideoUpload.update({ where: { id }, data: { nextAttemptAt: new Date() } });
    const again = await queue.claimNextJob(prisma, 'worker-x');
    expect(
      await queue.failJob(
        prisma,
        again!,
        'worker-x',
        { code: 'INVALID_MEDIA', message: 'bad', permanent: true },
        3,
        Date.now(),
      ),
    ).toBe('failed');
    row = await prisma.lessonVideoUpload.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ processingStatus: 'FAILED', processingErrorCode: 'INVALID_MEDIA' });
    expect(row.processingNotifiedAt).toBeNull();
  });

  it('محاولة قديمة لا تكتب فوق محاولة أحدث للعامل نفسه بعد انتهاء الإجارة', async () => {
    const id = await upload();
    const stale = await queue.claimNextJob(prisma, 'same-worker');
    await prisma.lessonVideoUpload.update({ where: { id }, data: { leaseExpiresAt: new Date(Date.now() - 1000) } });
    const fresh = await queue.claimNextJob(prisma, 'same-worker');
    expect(fresh).toMatchObject({ id, attempt: 2 });
    expect(await queue.renewLease(prisma, id, 'same-worker', stale!.attempt)).toBe(false);
    await queue.reportProgress(prisma, id, 'same-worker', 99, stale!.attempt);
    expect((await prisma.lessonVideoUpload.findUniqueOrThrow({ where: { id } })).processingProgress).toBe(0);
    expect(await queue.completeJob(prisma, stale!, 'same-worker', {
      durationSeconds: 1, renditions: [], sourceMeta: {}, manifestKey: 'stale', thumbnailKey: null, outputSizeMb: 1,
    }, Date.now())).toBe(false);
    expect(await queue.failJob(prisma, stale!, 'same-worker', { code: 'STALE', message: 'stale', permanent: true }, 3, Date.now())).toBe('lost');
    await queue.releaseJob(prisma, stale!, 'same-worker');
    expect(await prisma.lessonVideoUpload.findUniqueOrThrow({ where: { id } })).toMatchObject({
      processingStatus: 'PROCESSING', processingAttempts: 2, leaseOwner: 'same-worker',
    });
    await prisma.lessonVideoUpload.update({ where: { id }, data: { status: 'REJECTED' } });
  });

  it('إيقاف العامل يعيد المهمة فوراً بلا احتساب محاولة', async () => {
    const id = await upload();
    const job = await queue.claimNextJob(prisma, 'worker-stop');
    await queue.releaseJob(prisma, job!, 'worker-stop');
    const row = await prisma.lessonVideoUpload.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ processingStatus: 'QUEUED', processingAttempts: 0, leaseOwner: null });
    const again = await queue.claimNextJob(prisma, 'worker-stop');
    expect(again).toMatchObject({ id, attempt: 1 });
    await queue.releaseJob(prisma, again!, 'worker-stop');
    await prisma.lessonVideoUpload.update({ where: { id }, data: { status: 'REJECTED' } });
  });

  describe('الرفع المتعدّد (CranlUploadsService) على قاعدة حقيقية', () => {
    async function uploadsService(quota = 10) {
      const root = mkdtempSync(join(tmpdir(), 'etra-uploads-'));
      const store = new FsVideoStore(join(root, 'bucket'), 'https://bucket.test');
      const settings = {
        get: async (key: string) => (key === 'video.maxUploadMb' ? 2048 : quota),
      };
      const service = new CranlUploadsService(prisma, store, settings as never);
      return { service, store, root };
    }
    const mentor = () => ({ id: ids.mentor, role: 'MENTOR' }) as never;
    const MB = 1024 * 1024;

    afterAll(async () => {
      // رفعات هذا القسم أُنشئت عبر الخدمة لا عبر `upload()`.
      await prisma.lessonVideoUpload.deleteMany({
        where: { uploadedById: ids.mentor, id: { notIn: uploads } },
      });
    });

    it('السقف لا يُتجاوز بطلبات متزامنة، وإعادة الطلب نفسه لا تحجز مقعداً ثانياً', async () => {
      const { service, root } = await uploadsService(1);
      try {
        await prisma.lessonVideoUpload.updateMany({
          where: { uploadedById: ids.mentor, status: { in: ['PENDING', 'APPROVED'] } },
          data: { status: 'REJECTED' },
        });
        const results = await Promise.allSettled(
          Array.from({ length: 5 }, (_, i) =>
            service.requestUpload(mentor(), ids.lesson, {
              fileName: `مقطع-${i}.mp4`,
              sizeBytes: 3 * MB,
              clientRequestId: randomUUID(),
            }),
          ),
        );
        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        expect(
          await prisma.lessonVideoUpload.count({
            where: { uploadedById: ids.mentor, status: 'PENDING' },
          }),
        ).toBe(1);

        const { service: roomy } = await uploadsService(10);
        const requestId = randomUUID();
        const dto = { fileName: 'نفس الملف.mp4', sizeBytes: 3 * MB, clientRequestId: requestId };
        const first = await roomy.requestUpload(mentor(), ids.lesson, dto);
        const again = await roomy.requestUpload(mentor(), ids.lesson, dto);
        expect(again.uploadId).toBe(first.uploadId);
        // معرّف الطلب نفسه من مستخدم آخر لا يكشف الرفعة.
        await expect(
          roomy.requestUpload({ id: ids.outsider, role: 'MENTOR' } as never, ids.lesson, dto),
        ).rejects.toThrow(/مستعمل/);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('الإكمال يتحقّق من الأجزاء ومن بايتات الملف قبل أن يُدخله الطابور', async () => {
      const { service, store, root } = await uploadsService(10);
      try {
        await prisma.lessonVideoUpload.updateMany({
          where: { uploadedById: ids.mentor, status: 'PENDING' },
          data: { status: 'REJECTED' },
        });
        const size = 10 * MB + 5;
        const ticket = await service.requestUpload(mentor(), ids.lesson, {
          fileName: 'محاضرة.mp4',
          sizeBytes: size,
        });
        expect(ticket).toMatchObject({ partCount: 2, partSize: 8 * MB });
        const row = await prisma.lessonVideoUpload.findUniqueOrThrow({ where: { id: ticket.uploadId } });

        // مستخدم آخر لا يوقّع أجزاء رفعة غيره ولا يكملها (IDOR).
        const other = { id: ids.outsider, role: 'MENTOR' } as never;
        await expect(service.partUrls(other, ticket.uploadId, [1])).rejects.toThrow(/غير موجودة/);
        await expect(service.complete(other, ticket.uploadId)).rejects.toThrow(/غير موجودة/);

        const urls = await service.partUrls(mentor(), ticket.uploadId, [1, 2]);
        expect(urls.parts.map((part: { size: number }) => part.size)).toEqual([8 * MB, 2 * MB + 5]);
        await expect(service.partUrls(mentor(), ticket.uploadId, [3])).rejects.toThrow(/خارج/);

        // جزءٌ واحد فقط وصل ← الإكمال يُرفض ويُقال ما الناقص.
        const head = Buffer.alloc(8 * MB);
        head.writeUInt32BE(24, 0);
        head.write('ftyp', 4, 'latin1');
        store.receivePart(row.multipartUploadId!, 1, head);
        await expect(service.complete(mentor(), ticket.uploadId)).rejects.toThrow(/لم تصل 1 من 2/);
        expect((await service.uploadedParts(mentor(), ticket.uploadId)).uploaded).toEqual([
          { partNumber: 1, size: 8 * MB },
        ]);

        store.receivePart(row.multipartUploadId!, 2, Buffer.alloc(2 * MB + 5));
        const done = await service.complete(mentor(), ticket.uploadId);
        expect(done).toMatchObject({ processingStatus: 'QUEUED', sizeMb: 11 });
        // متساوي الأثر.
        expect(await service.complete(mentor(), ticket.uploadId)).toMatchObject({ processingStatus: 'QUEUED' });

        // ملف بامتداد mp4 وبايتات HTML ← يُرفض ويُحذف من الحاوية.
        const fake = await service.requestUpload(mentor(), ids.lesson, { fileName: 'ليس-مقطعاً.mp4', sizeBytes: 64 });
        const fakeRow = await prisma.lessonVideoUpload.findUniqueOrThrow({ where: { id: fake.uploadId } });
        store.receivePart(fakeRow.multipartUploadId!, 1, Buffer.from('<html>'.padEnd(64, ' ')));
        await expect(service.complete(mentor(), fake.uploadId)).rejects.toThrow(/ليس مقطع فيديو/);
        expect(await prisma.lessonVideoUpload.findUniqueOrThrow({ where: { id: fake.uploadId } })).toMatchObject({
          status: 'REJECTED',
        });
        expect(await store.keys(`videos/${fake.uploadId}/`)).toEqual([]);

        // امتداد غير مقبول يُرفض قبل أن يُنشأ شيء.
        await expect(
          service.requestUpload(mentor(), ids.lesson, { fileName: 'slides.pdf', sizeBytes: 64 }),
        ).rejects.toThrow(/الصيغ المقبولة/);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('طلبا إكمال متزامنان لا يعيدان مهمة سحبها العامل إلى الطابور', async () => {
      const { service, store, root } = await uploadsService(10);
      let releaseSecond!: () => void;
      let secondEntered!: () => void;
      const secondWaiting = new Promise<void>((resolve) => { secondEntered = resolve; });
      const gate = new Promise<void>((resolve) => { releaseSecond = resolve; });
      try {
        await prisma.lessonVideoUpload.updateMany({
          where: { uploadedById: ids.mentor, status: 'PENDING' }, data: { status: 'REJECTED' },
        });
        const ticket = await service.requestUpload(mentor(), ids.lesson, { fileName: 'متزامن.mp4', sizeBytes: 64 });
        const row = await prisma.lessonVideoUpload.findUniqueOrThrow({ where: { id: ticket.uploadId } });
        const bytes = Buffer.alloc(64);
        bytes.writeUInt32BE(24, 0);
        bytes.write('ftyp', 4, 'latin1');
        store.receivePart(row.multipartUploadId!, 1, bytes);
        const realRead = store.readRange.bind(store);
        let reads = 0;
        vi.spyOn(store, 'readRange').mockImplementation(async (...args) => {
          const body = await realRead(...args);
          if (++reads === 2) { secondEntered(); await gate; }
          return body;
        });
        // Start both from an UPLOADED checkpoint to exercise the exact retry
        // window without making a filesystem mock emulate S3 race semantics.
        await store.completeMultipart(row.originalKey!, row.multipartUploadId!, await store.listParts(row.originalKey!, row.multipartUploadId!));
        await prisma.lessonVideoUpload.update({ where: { id: row.id }, data: { processingStatus: 'UPLOADED', multipartUploadId: null } });
        const first = service.complete(mentor(), row.id);
        const second = service.complete(mentor(), row.id);
        await secondWaiting;
        expect(await first).toMatchObject({ processingStatus: 'QUEUED' });
        const job = await queue.claimNextJob(prisma, 'completion-race');
        expect(job?.id).toBe(row.id);
        releaseSecond();
        expect(await second).toMatchObject({ processingStatus: 'PROCESSING', leaseOwner: 'completion-race' });
        expect(await prisma.videoProcessingAttempt.count({ where: { uploadId: row.id } })).toBe(1);
        await prisma.lessonVideoUpload.update({ where: { id: row.id }, data: { status: 'REJECTED' } });
      } finally {
        releaseSecond?.();
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('إلغاء الرفع أثناء التحقق لا يعيد إنشاءه ولا يُدخله الطابور', async () => {
      const { service, store, root } = await uploadsService(10);
      let release!: () => void;
      let entered!: () => void;
      const waiting = new Promise<void>((resolve) => { entered = resolve; });
      const gate = new Promise<void>((resolve) => { release = resolve; });
      try {
        const ticket = await service.requestUpload(mentor(), ids.lesson, { fileName: 'إلغاء.mp4', sizeBytes: 64 });
        const row = await prisma.lessonVideoUpload.findUniqueOrThrow({ where: { id: ticket.uploadId } });
        const bytes = Buffer.alloc(64);
        bytes.writeUInt32BE(24, 0);
        bytes.write('ftyp', 4, 'latin1');
        store.receivePart(row.multipartUploadId!, 1, bytes);
        vi.spyOn(store, 'readRange').mockImplementationOnce(async () => { entered(); await gate; return bytes; });
        const completing = service.complete(mentor(), row.id);
        const rejected = expect(completing).rejects.toThrow(/أُلغي/);
        await waiting;
        await service.cancel(await prisma.lessonVideoUpload.findUniqueOrThrow({ where: { id: row.id } }));
        release();
        await rejected;
        expect(await prisma.lessonVideoUpload.findUnique({ where: { id: row.id } })).toBeNull();
        expect(await store.keys(`videos/${row.id}/`)).toEqual([]);
      } finally {
        release?.();
        rmSync(root, { recursive: true, force: true });
      }
    });
  });

  it.skipIf(!hasFfmpeg)(
    'الرحلة كاملة: ترميز حقيقي ← اعتماد ← جلسة طالب ← قوائم موقّعة، والغريب ممنوع',
    async () => {

      const root = mkdtempSync(join(tmpdir(), 'etra-queue-'));
      try {
        const store = new FsVideoStore(join(root, 'bucket'), 'https://bucket.test');
        const source = join(root, 'src.mp4');
        spawnSync('ffmpeg', [
          '-hide_banner', '-loglevel', 'error', '-y',
          '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30,noise=alls=20:allf=t',
          '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=48000',
          '-t', '5', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '6M', '-c:a', 'aac', '-shortest', source,
        ]);
        const id = await upload();
        await store.put(`videos/${id}/original`, readFileSync(source), { contentType: 'application/octet-stream' });

        const job = await queue.claimNextJob(prisma, 'worker-e2e');
        expect(job?.id).toBe(id);
        const started = Date.now();
        const result = await transcodeUpload({
          store,
          bins: ffmpegBinaries(process.env),
          uploadId: id,
          originalKey: job!.originalKey,
          attempt: job!.attempt,
          tmpRoot: root,
          preset: 'ultrafast',
          threads: 0,
          timeoutMs: 120_000,
        });
        expect(
          await queue.completeJob(
            prisma,
            job!,
            'worker-e2e',
            {
              durationSeconds: result.probe.durationSeconds,
              renditions: result.renditions as never,
              sourceMeta: result.probe as never,
              manifestKey: result.manifestKey,
              thumbnailKey: result.thumbnailKey,
              outputSizeMb: 1,
            },
            started,
          ),
        ).toBe(true);

        // الاعتماد كما تكتبه \`approve\`: المقطع في الدرس.
        await prisma.lessonVideoUpload.update({ where: { id }, data: { status: 'APPROVED' } });
        await prisma.lesson.update({ where: { id: ids.lesson }, data: { videoUploadId: id } });

        process.env.JWT_ACCESS_SECRET ??= 'queue-db-test-secret-value';
        const access = new CourseAccessService(prisma);
        const playback = new LessonVideoPlaybackService(prisma, access, store);
        const student = { id: ids.student, role: 'STUDENT' } as never;
        const session = await playback.lessonSession(student, ids.lesson);
        expect(session).toMatchObject({ format: 'hls', renditions: ['720p', '480p', '360p'] });
        expect(session.poster).toContain('https://bucket.test/videos/');
        const token = /stream\/([^/]+)\/master/.exec(session.src)![1]!;

        const master = await playback.playlist(token, null);
        expect(master).toContain('720p/index.m3u8');
        const variant = await playback.playlist(token, '480p');
        expect(variant).toContain(`https://bucket.test/videos/${id}/hls/a1/480p/seg_00000.m4s`);
        expect(variant).toMatch(/#EXT-X-MAP:URI="https:\/\/bucket\.test\//);
        await expect(playback.playlist(token, '1080p')).rejects.toThrow();

        // طالبٌ غير مسجَّل لا يحصل على جلسة.
        await expect(
          playback.lessonSession({ id: ids.outsider, role: 'STUDENT' } as never, ids.lesson),
        ).rejects.toThrow();
        // Existing sessions must not keep issuing manifests after access is
        // revoked or the account disabled. Already-issued segment URLs retain
        // their explicitly bounded lifetime.
        await prisma.enrollment.updateMany({ where: { studentId: ids.student, courseId: ids.course }, data: { status: 'CANCELLED' } });
        await expect(playback.playlist(token, null)).rejects.toThrow(/مسجلاً/);
        await prisma.enrollment.updateMany({ where: { studentId: ids.student, courseId: ids.course }, data: { status: 'ACTIVE' } });
        await prisma.user.update({ where: { id: ids.student }, data: { status: 'SUSPENDED' } });
        await expect(playback.playlist(token, null)).rejects.toThrow(/لم تعد جلسة/);
        await prisma.user.update({ where: { id: ids.student }, data: { status: 'ACTIVE' } });
        // مقطعٌ استُبدل تموت جلساته فوراً.
        await prisma.lesson.update({ where: { id: ids.lesson }, data: { videoUploadId: null } });
        await expect(playback.playlist(token, null)).rejects.toThrow(/لم يعد متاحاً/);
        // رمزٌ مزوَّر.
        await expect(playback.playlist(`${token.slice(0, -2)}xx`, null)).rejects.toThrow();
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );
});
