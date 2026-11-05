import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

/**
 * دورة التعلّم كاملة على قاعدة حقيقية: المرشد ينشئ وحدات ودروساً واختباراً
 * بأسئلته، ثم الطالب يسجّل ويقرأ الهيكل ويكمل الدروس ويؤدي الاختبار ويؤكد
 * الاسم حتى تصدر الشهادة.
 *
 * هذا ما تستهلكه شاشات `learnScreens.tsx` و`mentorAuthoring.tsx` حرفياً — أي
 * تغيير يكسر العقد يسقط هنا قبل أن يصل لطالب دفع مقابل الدورة.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn(
    '[e2e] TEST_DATABASE_URL غير مضبوط — تُخطّى اختبارات مسار التعلّم.',
  );
}

describeE2E('مسار التعلّم (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;

  let adminToken = '';
  let studentToken = '';
  let otherToken = '';

  let courseId = '';
  let moduleId = '';
  let videoLessonId = '';
  let textLessonId = '';
  let quizId = '';
  let questionId = '';
  let resourceId = '';

  const VIDEO_SECONDS = 600;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);

    const res = await http()
      .post('/api/auth/bootstrap-admin')
      .send({
        fullName: 'مالك المنصة',
        email: 'owner@learn.test',
        password: 'OwnerPass123',
        token: BOOTSTRAP_TOKEN,
      })
      .expect(201);
    adminToken = unwrap<{ accessToken: string }>(res.body).accessToken;

    studentToken = await registerAndVerify(http, codes, {
      fullName: 'طالب التعلّم',
      email: 'student@learn.test',
      password: 'StudentPass123',
    });
    otherToken = await registerAndVerify(http, codes, {
      fullName: 'طالب غير مسجّل',
      email: 'outsider@learn.test',
      password: 'OutsiderPass123',
    });
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  const asAdmin = (req: request.Test) =>
    req.set('Authorization', `Bearer ${adminToken}`);
  const asStudent = (req: request.Test) =>
    req.set('Authorization', `Bearer ${studentToken}`);

  // ──────────────────────── تأليف المحتوى (المرشد) ────────────────────────

  it('ينشئ المرشد دورة مجانية منشورة', async () => {
    const res = await asAdmin(http().post('/api/courses'))
      .send({
        title: 'أساسيات الأمن السيبراني',
        slug: 'cyber-basics',
        deliveryMode: 'RECORDED',
        shortDescription: 'مدخل عملي',
        price: 0,
        isFree: true,
        level: 'BEGINNER',
        status: 'PUBLISHED',
      })
      .expect(201);
    courseId = unwrap<{ id: string }>(res.body).id;
    expect(courseId).toBeTruthy();
  });

  it('يحرّر حذفُ الدورة معرّفَها فيمكن إنشاؤها من جديد', async () => {
    // الحذف ناعم و`slug` فريد على مستوى الجدول كله: بلا تحرير المعرّف يجتاز
    // الإنشاء الجديدُ فحصَ التكرار ثم ينفجر الإدراج بخطأ خادم.
    const created = await asAdmin(http().post('/api/courses'))
      .send({
        title: 'دورة مؤقتة',
        slug: 'temp-course',
        price: 0,
        isFree: true,
      })
      .expect(201);
    const tempId = unwrap<{ id: string }>(created.body).id;

    await asAdmin(http().post('/api/courses'))
      .send({ title: 'تعارض', slug: 'temp-course', price: 0, isFree: true })
      .expect(409);

    await asAdmin(http().delete(`/api/courses/${tempId}`)).expect(200);

    await asAdmin(http().post('/api/courses'))
      .send({
        title: 'دورة بنفس المعرّف',
        slug: 'temp-course',
        price: 0,
        isFree: true,
      })
      .expect(201);
  });

  it('يرفض نقل معرّف دورة إلى معرّف دورة أخرى قائمة', async () => {
    await asAdmin(http().patch(`/api/courses/${courseId}`))
      .send({ slug: 'temp-course' })
      .expect(409);

    // وتعديل الدورة بمعرّفها نفسه ليس تعارضاً
    await asAdmin(http().patch(`/api/courses/${courseId}`))
      .send({ slug: 'cyber-basics' })
      .expect(200);
  });

  it('يضيف وحدة ودرسين — فيديو ونص', async () => {
    const moduleRes = await asAdmin(http().post('/api/content/modules'))
      .send({ courseId, title: 'الوحدة الأولى', order: 0 })
      .expect(201);
    moduleId = unwrap<{ id: string }>(moduleRes.body).id;

    const videoRes = await asAdmin(http().post('/api/content/lessons'))
      .send({
        moduleId,
        title: 'ما هو الأمن السيبراني؟',
        type: 'VIDEO',
        order: 0,
        videoUrl: 'https://cdn.etra.test/lesson-1.mp4',
        durationSeconds: VIDEO_SECONDS,
      })
      .expect(201);
    videoLessonId = unwrap<{ id: string }>(videoRes.body).id;

    const textRes = await asAdmin(http().post('/api/content/lessons'))
      .send({
        moduleId,
        title: 'مصطلحات أساسية',
        type: 'TEXT',
        order: 1,
        content: 'التشفير، التوثيق، والتفويض.',
      })
      .expect(201);
    textLessonId = unwrap<{ id: string }>(textRes.body).id;
  });

  it('يضيف المرشد مرفقاً للدرس ويرفض رابطاً غير صالح', async () => {
    await asAdmin(http().post('/api/content/resources'))
      .send({ lessonId: textLessonId, title: 'ملخص', fileUrl: 'ليس رابطاً' })
      .expect(400);

    const res = await asAdmin(http().post('/api/content/resources'))
      .send({
        lessonId: textLessonId,
        title: 'ملخّص الوحدة الأولى',
        fileUrl: 'https://files.etra.test/unit-1.pdf',
        fileType: 'pdf',
      })
      .expect(201);
    resourceId = unwrap<{ id: string }>(res.body).id;
  });

  it('يمنع الطالب من إضافة مرفق', async () => {
    await asStudent(http().post('/api/content/resources'))
      .send({
        lessonId: textLessonId,
        title: 'مرفق مهرَّب',
        fileUrl: 'https://files.etra.test/x.pdf',
      })
      .expect(403);
  });

  it('ينشئ اختباراً ويضيف له سؤالاً — الاختبار يبدأ بلا أسئلة', async () => {
    const quizRes = await asAdmin(http().post('/api/quizzes'))
      .send({
        courseId,
        lessonId: videoLessonId,
        title: 'اختبار الوحدة الأولى',
        passingScore: 50,
      })
      .expect(201);
    quizId = unwrap<{ id: string }>(quizRes.body).id;

    const questionRes = await asAdmin(
      http().post(`/api/quizzes/${quizId}/questions`),
    )
      .send({
        type: 'MCQ',
        text: 'أي مما يلي مثال على التوثيق؟',
        points: 2,
        options: [
          { text: 'كلمة المرور', isCorrect: true },
          { text: 'ضغط الملفات', isCorrect: false },
        ],
      })
      .expect(201);
    const question = unwrap<{ id: string; options: { id: string }[] }>(
      questionRes.body,
    );
    questionId = question.id;
    expect(question.options).toHaveLength(2);
  });

  it('يرفض سؤالاً بلا إجابة صحيحة واحدة', async () => {
    await asAdmin(http().post(`/api/quizzes/${quizId}/questions`))
      .send({
        type: 'MCQ',
        text: 'سؤال بلا إجابة صحيحة',
        options: [
          { text: 'أ', isCorrect: false },
          { text: 'ب', isCorrect: false },
        ],
      })
      .expect(400);
  });

  it('يرفض نوع سؤال لا يستطيع المصحّح الآلي تقييمه', async () => {
    await asAdmin(http().post(`/api/quizzes/${quizId}/questions`))
      .send({
        type: 'ESSAY',
        text: 'اشرح مفهوم التشفير',
        options: [
          { text: 'أ', isCorrect: true },
          { text: 'ب', isCorrect: false },
        ],
      })
      .expect(400);
  });

  it('لا تكشف نسخة الطالب الإجابات الصحيحة', async () => {
    const res = await asAdmin(
      http().get(`/api/quizzes/${quizId}/manage`),
    ).expect(200);
    const managed = unwrap<{
      questions: { options: { isCorrect: boolean }[] }[];
    }>(res.body);
    // نسخة المرشد تكشفها
    expect(managed.questions[0]?.options.some((o) => o.isCorrect)).toBe(true);
  });

  // ──────────────────────────── وصول الطالب ────────────────────────────

  it('يمنع غير المسجَّل من قراءة هيكل الدورة', async () => {
    await http()
      .get(`/api/courses/${courseId}/structure`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(403);
  });

  it('يسجّل الطالب في الدورة المجانية', async () => {
    await asStudent(http().post('/api/enrollments'))
      .send({ courseId })
      .expect(201);
  });

  it('يقرأ الطالب الهيكل كاملاً بالاختبارات وبلا إجابات صحيحة', async () => {
    const res = await asStudent(
      http().get(`/api/courses/${courseId}/structure`),
    ).expect(200);
    const structure = unwrap<{
      modules: Array<{
        lessons: Array<{
          id: string;
          resources: Array<{ id: string; title: string; fileUrl: string }>;
          quizzes: Array<{ id: string; _count: { questions: number } }>;
        }>;
      }>;
    }>(res.body);

    expect(structure.modules).toHaveLength(1);
    const lessons = structure.modules[0]!.lessons;
    expect(lessons).toHaveLength(2);

    const video = lessons.find((l) => l.id === videoLessonId)!;
    expect(video.quizzes).toHaveLength(1);
    expect(video.quizzes[0]!._count.questions).toBe(1);

    // المرفق الذي أضافه المرشد يصل الطالب في المسار نفسه
    const text = lessons.find((l) => l.id === textLessonId)!;
    expect(text.resources).toHaveLength(1);
    expect(text.resources[0]!.fileUrl).toBe(
      'https://files.etra.test/unit-1.pdf',
    );
    // الحماية الحرجة: لا أسئلة ولا إجابات في مسار الهيكل
    expect(JSON.stringify(structure)).not.toContain('isCorrect');
    expect(JSON.stringify(structure)).not.toContain('كلمة المرور');
  });

  it('يحجب الإجابة الصحيحة عن نسخة الطالب من الاختبار', async () => {
    const res = await asStudent(http().get(`/api/quizzes/${quizId}`)).expect(
      200,
    );
    const quiz = unwrap<{
      questions: Array<{ options: Record<string, unknown>[] }>;
    }>(res.body);
    for (const option of quiz.questions[0]!.options) {
      expect(option).not.toHaveProperty('isCorrect');
    }
  });

  // ──────────────────────────── تقدّم الطالب ────────────────────────────

  it('يرفض إكمال درس فيديو قبل بلوغ ٩٠٪ من مدته', async () => {
    await asStudent(http().post('/api/enrollments/progress'))
      .send({ lessonId: videoLessonId, watchedSeconds: 60, completed: true })
      .expect(400);
  });

  /**
   * المدة يقيسها الخادم من لحظة فتح الدرس لا من رقم المتصفح: سحب الشريط إلى
   * آخره (أو طلب مصنوع) كان يُكمل الدرس فوراً.
   */
  it('يرفض إكمالاً فورياً بعد فتح الدرس مهما ادّعى المتصفح', async () => {
    await asStudent(http().post('/api/enrollments/progress'))
      .send({ lessonId: videoLessonId, watchedSeconds: 0, completed: false })
      .expect(201);
    await asStudent(http().post('/api/enrollments/progress'))
      .send({
        lessonId: videoLessonId,
        watchedSeconds: VIDEO_SECONDS,
        completed: true,
      })
      .expect(400);
  });

  it('يقبل الإكمال عند بلوغ عتبة المشاهدة ويحسب النسبة', async () => {
    // مضى على فتح الدرس ما يكفي مشاهدته.
    await prisma.lessonProgress.updateMany({
      where: { lessonId: videoLessonId },
      data: { createdAt: new Date(Date.now() - VIDEO_SECONDS * 1000) },
    });
    const res = await asStudent(http().post('/api/enrollments/progress'))
      .send({
        lessonId: videoLessonId,
        watchedSeconds: Math.ceil(VIDEO_SECONDS * 0.9),
        completed: true,
      })
      .expect(201);
    const progress = unwrap<{ progressPercent: number; completed: boolean }>(
      res.body,
    );
    expect(progress.progressPercent).toBe(50);
    expect(progress.completed).toBe(false);
  });

  it('يعيد مسار التقدّم حالة كل درس كما تقرأها الواجهة', async () => {
    const res = await asStudent(
      http().get(`/api/enrollments/${courseId}/progress`),
    ).expect(200);
    const enrollment = unwrap<{
      progressPercent: number;
      lessonProgress: Array<{ lessonId: string; status: string }>;
    }>(res.body);
    expect(enrollment.progressPercent).toBe(50);
    expect(
      enrollment.lessonProgress.find((row) => row.lessonId === videoLessonId)
        ?.status,
    ).toBe('COMPLETED');
  });

  // ──────────────────────────── أداء الاختبار ────────────────────────────

  it('يبدأ الطالب محاولة ويسلّمها فتُصحَّح آلياً', async () => {
    const startRes = await asStudent(
      http().post(`/api/quizzes/${quizId}/attempts`),
    ).expect(201);
    const attemptId = unwrap<{ id: string }>(startRes.body).id;

    const quizRes = await asStudent(
      http().get(`/api/quizzes/${quizId}`),
    ).expect(200);
    const quiz = unwrap<{
      questions: Array<{
        id: string;
        options: Array<{ id: string; text: string }>;
      }>;
    }>(quizRes.body);
    const correct = quiz.questions[0]!.options.find(
      (o) => o.text === 'كلمة المرور',
    )!;

    const submitRes = await asStudent(
      http().post(`/api/quizzes/attempts/${attemptId}/submit`),
    )
      .send({
        answers: [
          { questionId: quiz.questions[0]!.id, selectedOptionId: correct.id },
        ],
      })
      .expect(201);
    const outcome = unwrap<{ score: number; passed: boolean }>(submitRes.body);
    expect(outcome.score).toBe(100);
    expect(outcome.passed).toBe(true);
  });

  it('يرفض تسليم المحاولة مرتين', async () => {
    const startRes = await asStudent(
      http().post(`/api/quizzes/${quizId}/attempts`),
    ).expect(201);
    const attemptId = unwrap<{ id: string }>(startRes.body).id;

    const body = { answers: [{ questionId, selectedOptionId: undefined }] };
    await asStudent(http().post(`/api/quizzes/attempts/${attemptId}/submit`))
      .send(body)
      .expect(201);
    await asStudent(http().post(`/api/quizzes/attempts/${attemptId}/submit`))
      .send(body)
      .expect(400);
  });

  it('يمنع تعديل سؤال أجاب عنه طلاب', async () => {
    await asAdmin(http().patch(`/api/quizzes/questions/${questionId}`))
      .send({ text: 'نص معدَّل بعد الإجابات' })
      .expect(400);
    await asAdmin(http().delete(`/api/quizzes/questions/${questionId}`)).expect(
      400,
    );
  });

  // ──────────────────────── الإتمام وإصدار الشهادة ────────────────────────

  it('يجهز الشهادة عند إكمال آخر درس ويصدرها بعد تأكيد الاسم', async () => {
    const res = await asStudent(http().post('/api/enrollments/progress'))
      .send({ lessonId: textLessonId, watchedSeconds: 0, completed: true })
      .expect(201);
    const progress = unwrap<{ progressPercent: number; completed: boolean }>(
      res.body,
    );
    expect(progress.progressPercent).toBe(100);
    expect(progress.completed).toBe(true);

    const enrollment = await prisma.enrollment.findFirstOrThrow({
      where: { courseId },
    });
    expect(await prisma.certificate.count({ where: { courseId } })).toBe(0);
    // شهادة المعسكر تُستلم بعد استبيان الختام (1.63.0)، كما يفعل الطالب.
    await asStudent(http().post('/api/certificates/feedback'))
      .send({ enrollmentId: enrollment.id, overallRating: 4, hadIssues: false, skillsImpact: 'PARTIALLY' })
      .expect(201);
    await asStudent(http().post('/api/certificates/claim'))
      .send({
        enrollmentId: enrollment.id,
        studentName: 'طالب التعلّم',
        confirmed: true,
      })
      .expect(201);

    const certificates = await prisma.certificate.findMany({
      where: { courseId },
    });
    expect(certificates).toHaveLength(1);
    expect(certificates[0]!.status).toBe('ISSUED');
  });

  it('يفتح مستند الشهادة برمز التحقق العام بلا تسجيل دخول', async () => {
    const certificate = await prisma.certificate.findFirstOrThrow({
      where: { courseId },
    });

    // الواجهة تبني الرابط من verificationCode — الرقم التسلسلي لا يعمل
    await http()
      .get(`/api/certificates/document/${certificate.verificationCode}`)
      .expect(200)
      .expect('Content-Type', /html/);
    await http()
      .get(`/api/certificates/document/${certificate.certificateNumber}`)
      .expect(404);
  });

  it('يختفي المرفق المحذوف عن الطالب', async () => {
    await asAdmin(http().delete(`/api/content/resources/${resourceId}`)).expect(
      200,
    );

    const res = await asStudent(
      http().get(`/api/courses/${courseId}/structure`),
    ).expect(200);
    const structure = unwrap<{
      modules: Array<{ lessons: Array<{ id: string; resources: unknown[] }> }>;
    }>(res.body);
    const text = structure.modules
      .flatMap((m) => m.lessons)
      .find((l) => l.id === textLessonId)!;
    expect(text.resources).toHaveLength(0);
  });

  it('يُدرج الشهادة في قائمة الطالب برمز التحقق', async () => {
    const res = await asStudent(http().get('/api/certificates/mine')).expect(
      200,
    );
    const rows = unwrap<Array<{ verificationCode: string; status: string }>>(
      res.body,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.verificationCode).toBeTruthy();
    expect(rows[0]!.status).toBe('ISSUED');
  });
  it('excludes deleted completed lessons from the progress numerator', async () => {
    await prisma.lesson.update({
      where: { id: videoLessonId },
      data: { deletedAt: new Date() },
    });
    const res = await asStudent(http().post('/api/enrollments/progress'))
      .send({ lessonId: textLessonId, watchedSeconds: 0, completed: true })
      .expect(201);
    expect(unwrap<{ progressPercent: number }>(res.body).progressPercent).toBe(
      100,
    );
  });

  it('rejects reads and writes after enrollment expiry', async () => {
    await prisma.enrollment.updateMany({
      where: { courseId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await asStudent(http().get(`/api/enrollments/${courseId}/progress`)).expect(
      404,
    );
    await asStudent(http().post('/api/enrollments/progress'))
      .send({ lessonId: textLessonId, watchedSeconds: 0, completed: true })
      .expect(400);
  });
});
