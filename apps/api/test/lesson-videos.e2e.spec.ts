import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
import type { PrismaService } from '../src/database/prisma/prisma.service';
import type { IVideoProvider } from '../src/modules/storage/providers/video-provider.interface';

/**
 * رفع مقاطع الدروس عبر المنصة وموافقة الأدمن عليها — على قاعدة وتطبيق
 * حقيقيين، والمزوّد وحده مُحاكى (لا شبكة خارجية في e2e).
 *
 * ما يقيسه هذا الملف ليس رموز الاستجابة بل **من يرى المقطع ومتى**: مسارٌ يردّ
 * ٢٠٠ ويُظهر مقطعاً لم يُراجَع هو بالضبط العطب الذي بُنيت هذه الميزة لمنعه.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn(
    '[e2e] TEST_DATABASE_URL غير مضبوط — تُخطّى اختبارات رفع مقاطع الدروس.',
  );
}

describeE2E('رفع مقاطع الدروس بموافقة الأدمن (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;

  const admin = {
    fullName: 'مالك المنصة',
    email: 'lv-owner@etra.test',
    password: 'OwnerPass123',
  };
  const mentor = {
    fullName: 'مرشد المعسكر',
    email: 'lv-mentor@etra.test',
    password: 'MentorPass123',
  };
  const outsider = {
    fullName: 'مرشد آخر',
    email: 'lv-outsider@etra.test',
    password: 'OtherPass123',
  };
  const student = {
    fullName: 'طالب مسجَّل',
    email: 'lv-student@etra.test',
    password: 'StudentPass123',
  };

  let adminToken = '';
  let mentorToken = '';
  let outsiderToken = '';
  let studentToken = '';
  let courseId = '';
  let lessonId = '';

  /** المقطع الذي «يرفعه» المزوّد المحاكى في كل نداء تذكرة. */
  let lastVideoId = '';
  let videoProvider: IVideoProvider;
  const deleted: string[] = [];

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());

    // المزوّد الحقيقي يُحاكى في مكانه: الحقن والحرّاس والمسارات كلها حقيقية،
    // ولا يخرج نداء واحد إلى Bunny.
    const { VIDEO_PROVIDER } = await import(
      '../src/modules/storage/providers/video-provider.interface'
    );
    const video = app.get<IVideoProvider>(VIDEO_PROVIDER);
    videoProvider = video;
    // بيئة الاختبار بلا مفاتيح Bunny، والخدمة ترفض الرفع بـ503 حين لا مزوّد
    // مهيّأ. نثبّت العلم لنختبر المسار نفسه لا غياب الإعداد.
    vi.spyOn(video, 'isConfigured', 'get').mockReturnValue(true);
    vi.spyOn(video, 'createTusUpload').mockImplementation(async () => {
      lastVideoId = `video-${randomUUID()}`;
      return {
        videoId: lastVideoId,
        libraryId: 'lib',
        endpoint: 'https://video.bunnycdn.com/tusupload',
        signature: 'sig',
        expirationTime: Math.floor(Date.now() / 1000) + 3600,
      };
    });
    vi.spyOn(video, 'getVideo').mockResolvedValue({
      sizeBytes: 5 * 1024 * 1024,
      durationSeconds: 120,
      encoded: true,
    });
    vi.spyOn(video, 'deleteVideo').mockImplementation(async (id: string) => {
      deleted.push(id);
    });
    vi.spyOn(video, 'getPlaybackUrl').mockImplementation(
      (id: string) => `https://playback.test/${id}`,
    );

    const codes = await captureOtpCodes(app);

    const bootstrap = await http()
      .post('/api/auth/bootstrap-admin')
      .send({ ...admin, token: BOOTSTRAP_TOKEN })
      .expect(201);
    adminToken = unwrap<{ accessToken: string }>(bootstrap.body).accessToken;

    // الترقية بعد إصدار الرمز مقصودة: `JwtStrategy` يقرأ الدور من القاعدة في
    // كل طلب، فلا حاجة لإعادة دخول.
    mentorToken = await registerAndVerify(http, codes, mentor);
    const mentorId = (
      await prisma.user.update({
        where: { email: mentor.email },
        data: { role: 'MENTOR' },
        select: { id: true },
      })
    ).id;

    outsiderToken = await registerAndVerify(http, codes, outsider);
    await prisma.user.update({
      where: { email: outsider.email },
      data: { role: 'MENTOR' },
    });

    studentToken = await registerAndVerify(http, codes, student);
    const studentId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: student.email },
        select: { id: true },
      })
    ).id;

    const category = await prisma.category.create({
      data: { name: 'برمجة', slug: 'programming' },
    });
    const course = await prisma.course.create({
      data: {
        title: 'معسكر الفيديو',
        slug: 'video-bootcamp',
        description: 'وصف',
        price: 100,
        isFree: false,
        status: 'PUBLISHED',
        kind: 'BOOTCAMP',
        categoryId: category.id,
        mentorId,
        createdById: mentorId,
      },
    });
    courseId = course.id;

    const courseModule = await prisma.module.create({
      data: { courseId, title: 'الوحدة الأولى', order: 0 },
    });
    lessonId = (
      await prisma.lesson.create({
        data: {
          moduleId: courseModule.id,
          title: 'الدرس الأول',
          type: 'VIDEO',
          order: 0,
        },
      })
    ).id;

    await prisma.enrollment.create({
      data: { studentId, courseId, status: 'ACTIVE' },
    });
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  /** الدرس كما يراه الطالب في هيكل المعسكر. */
  async function lessonAsStudent() {
    const res = await http()
      .get(`/api/courses/${courseId}/structure`)
      .set(auth(studentToken))
      .expect(200);
    const structure = unwrap<{
      modules: {
        lessons: {
          id: string;
          bunnyVideoId: string | null;
          _count?: { videoUploads: number };
        }[];
      }[];
    }>(res.body);
    const lesson = structure.modules
      .flatMap((m) => m.lessons)
      .find((item) => item.id === lessonId);
    if (!lesson) throw new Error('الدرس غير موجود في هيكل المعسكر');
    return lesson;
  }

  async function uploadAsMentor(): Promise<string> {
    const res = await http()
      .post('/api/lesson-videos/upload')
      .set(auth(mentorToken))
      .send({ lessonId, fileName: 'درس.mp4', sizeBytes: 5 * 1024 * 1024 })
      .expect(201);
    const ticket = unwrap<{ uploadId: string; signature: string }>(res.body);
    await http()
      .post(`/api/lesson-videos/${ticket.uploadId}/complete`)
      .set(auth(mentorToken))
      .send({})
      .expect(200);
    return ticket.uploadId;
  }

  let firstUploadId = '';
  let firstVideoId = '';

  it('المرشد يحصل على تذكرة رفع بلا أي أثر لمفتاح المزوّد', async () => {
    const res = await http()
      .post('/api/lesson-videos/upload')
      .set(auth(mentorToken))
      .send({ lessonId, fileName: 'درس.mp4', sizeBytes: 5 * 1024 * 1024 })
      .expect(201);

    const ticket = unwrap<Record<string, unknown>>(res.body);
    expect(ticket.uploadId).toBeTruthy();
    expect(ticket.endpoint).toBe('https://video.bunnycdn.com/tusupload');
    expect(JSON.stringify(ticket)).not.toContain('AccessKey');
    firstUploadId = ticket.uploadId as string;
    firstVideoId = lastVideoId;
  });

  it('الإكمال يسجّل حقيقة الملف من المزوّد، والدرس ما زال بلا مقطع', async () => {
    await http()
      .post(`/api/lesson-videos/${firstUploadId}/complete`)
      .set(auth(mentorToken))
      .send({})
      .expect(200);

    const upload = await prisma.lessonVideoUpload.findUniqueOrThrow({
      where: { id: firstUploadId },
    });
    expect(upload.status).toBe('PENDING');
    expect(upload.sizeMb).toBe(5);
    expect(upload.durationSeconds).toBe(120);

    const lesson = await prisma.lesson.findUniqueOrThrow({
      where: { id: lessonId },
    });
    expect(lesson.bunnyVideoId).toBeNull();
  });

  it('الطالب يرى الدرس ويرى أن مقطعه قيد المراجعة لا أنه ناقص', async () => {
    const lesson = await lessonAsStudent();
    expect(lesson.bunnyVideoId).toBeNull();
    expect(lesson._count?.videoUploads).toBe(1);
  });

  it('مرشد من خارج المعسكر لا يستطيع الرفع إليه', async () => {
    await http()
      .post('/api/lesson-videos/upload')
      .set(auth(outsiderToken))
      .send({ lessonId, fileName: 'تسلل.mp4', sizeBytes: 1024 })
      .expect(403);
  });

  it('الطالب لا يبلغ طابور المراجعة ولا المعاينة', async () => {
    await http()
      .get('/api/lesson-videos/admin/pending')
      .set(auth(studentToken))
      .expect(403);
    await http()
      .get(`/api/lesson-videos/admin/${firstUploadId}/preview`)
      .set(auth(studentToken))
      .expect(403);
  });

  it('الأدمن يعاين المقطع قبل اعتماده — وهو ليس في أي درس بعد', async () => {
    const res = await http()
      .get(`/api/lesson-videos/admin/${firstUploadId}/preview`)
      .set(auth(adminToken))
      .expect(200);
    expect(unwrap<{ url: string }>(res.body).url).toContain(firstVideoId);
  });

  it('الاعتماد يُظهر المقطع للطالب', async () => {
    const queue = await http()
      .get('/api/lesson-videos/admin/pending')
      .set(auth(adminToken))
      .expect(200);
    expect(unwrap<{ id: string }[]>(queue.body)).toHaveLength(1);

    await http()
      .post(`/api/lesson-videos/admin/${firstUploadId}/approve`)
      .set(auth(adminToken))
      .send({})
      .expect(200);

    const lesson = await lessonAsStudent();
    expect(lesson.bunnyVideoId).toBe(firstVideoId);
    expect(lesson._count?.videoUploads).toBe(0);
  });

  it('الرفض يحذف الملف من المزوّد ويحفظ السبب ولا يمسّ المقطع المعتمد', async () => {
    const secondUploadId = await uploadAsMentor();
    const secondVideoId = lastVideoId;

    await http()
      .post(`/api/lesson-videos/admin/${secondUploadId}/reject`)
      .set(auth(adminToken))
      .send({ note: 'جودة الصوت غير مقبولة' })
      .expect(200);

    const upload = await prisma.lessonVideoUpload.findUniqueOrThrow({
      where: { id: secondUploadId },
    });
    expect(upload.status).toBe('REJECTED');
    expect(upload.reviewNote).toBe('جودة الصوت غير مقبولة');
    expect(upload.purgedAt).not.toBeNull();
    expect(deleted).toContain(secondVideoId);

    // الدرس بقي يعمل بمقطعه المعتمد طوال الوقت
    const lesson = await prisma.lesson.findUniqueOrThrow({
      where: { id: lessonId },
    });
    expect(lesson.bunnyVideoId).toBe(firstVideoId);
  });

  it('لا يُعتمد مقطع ما زال يُرمَّز — الدرس يبقى على مقطعه العامل', async () => {
    const uploadId = await uploadAsMentor();
    const ready = {
      sizeBytes: 5 * 1024 * 1024,
      durationSeconds: 120,
      encoded: true,
    };
    vi.spyOn(videoProvider, 'getVideo').mockResolvedValue({
      ...ready,
      encoded: false,
    });

    await http()
      .post(`/api/lesson-videos/admin/${uploadId}/approve`)
      .set(auth(adminToken))
      .send({})
      .expect(409);

    // لا الدرس تغيّر ولا سجل الرفعة — الاعتماد كلٌّ أو لا شيء.
    const lesson = await prisma.lesson.findUniqueOrThrow({
      where: { id: lessonId },
    });
    expect(lesson.bunnyVideoId).toBe(firstVideoId);
    const upload = await prisma.lessonVideoUpload.findUniqueOrThrow({
      where: { id: uploadId },
    });
    expect(upload.status).toBe('PENDING');

    // ثم نُعيد الحال لبقية الاختبارات ونغلق هذه الرفعة.
    vi.spyOn(videoProvider, 'getVideo').mockResolvedValue(ready);
    await http()
      .post(`/api/lesson-videos/admin/${uploadId}/reject`)
      .set(auth(adminToken))
      .send({ note: 'إغلاق حالة الاختبار' })
      .expect(200);
  });

  it('إلغاء رفعةٍ فشل حذف ملفها يُبقي السجل ويحرّر المقعد', async () => {
    const res = await http()
      .post('/api/lesson-videos/upload')
      .set(auth(mentorToken))
      .send({ lessonId, fileName: 'ملغاة.mp4', sizeBytes: 1024 })
      .expect(201);
    const { uploadId } = unwrap<{ uploadId: string }>(res.body);

    // `Once` وحدها: النداء التالي يعود للمحاكي الأصلي بلا استرجاعٍ يدوي.
    vi.mocked(videoProvider.deleteVideo).mockRejectedValueOnce(
      new Error('bunny down'),
    );

    await http()
      .delete(`/api/lesson-videos/${uploadId}`)
      .set(auth(mentorToken))
      .expect(200);

    const upload = await prisma.lessonVideoUpload.findUniqueOrThrow({
      where: { id: uploadId },
    });
    // السجل باقٍ ليُعاد الحذف، والمقعد تحرّر لأن الحالة لم تعد PENDING.
    expect(upload.status).toBe('REJECTED');
    expect(upload.purgedAt).toBeNull();
  });

  it('انحدار أمني: تعديل الدرس لا يستطيع كتابة معرّف مقطع لم يُراجَع', async () => {
    await http()
      .patch(`/api/content/lessons/${lessonId}`)
      .set(auth(mentorToken))
      .send({ bunnyVideoId: 'مقطع-مهرَّب' })
      .expect(200);

    const lesson = await prisma.lesson.findUniqueOrThrow({
      where: { id: lessonId },
    });
    expect(lesson.bunnyVideoId).toBe(firstVideoId);
  });

  it('حذف الدرس يحذف مقاطعه من المزوّد فلا تبقى مدفوعة', async () => {
    await http()
      .delete(`/api/content/lessons/${lessonId}`)
      .set(auth(mentorToken))
      .expect(200);

    expect(deleted).toContain(firstVideoId);
  });
});
