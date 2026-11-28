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
 * الجلسات المباشرة والمجتمع والمحادثات على قاعدة حقيقية.
 *
 * التركيز على القواعد التي لا يكشفها اختبار الوحدة: قيود القاعدة (حجز الفتحة
 * مرتين)، وحدود الصلاحية عبر HTTP، وفلتر الكلمات المشترك.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn('[e2e] TEST_DATABASE_URL غير مضبوط — تُخطّى اختبارات التعاون.');
}

describeE2E('التعاون: جلسات ومجتمع ومحادثات (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;

  let adminToken = '';
  let mentorToken = '';
  let studentToken = '';
  let strangerToken = '';

  let mentorId = '';
  let studentId = '';
  let strangerId = '';

  const hourFromNow = (hours: number) =>
    new Date(Date.now() + hours * 3_600_000).toISOString();

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);

    const bootstrap = await http()
      .post('/api/auth/bootstrap-admin')
      .send({
        fullName: 'مالك المنصة',
        email: 'owner@collab.test',
        password: 'OwnerPass123',
        token: BOOTSTRAP_TOKEN,
      })
      .expect(201);
    adminToken = unwrap<{ accessToken: string }>(bootstrap.body).accessToken;

    await registerAndVerify(http, codes, {
      fullName: 'مرشد إترا',
      email: 'mentor@collab.test',
      password: 'MentorPass123',
    });
    studentToken = await registerAndVerify(http, codes, {
      fullName: 'طالب إترا',
      email: 'student@collab.test',
      password: 'StudentPass123',
    });
    strangerToken = await registerAndVerify(http, codes, {
      fullName: 'طالب غريب',
      email: 'stranger@collab.test',
      password: 'StrangerPass123',
    });

    // الترقية لمرشد تتم في القاعدة — لا مسار عام لتغيير الدور
    const mentor = await prisma.user.update({
      where: { email: 'mentor@collab.test' },
      data: { role: 'MENTOR' },
    });
    mentorId = mentor.id;
    studentId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'student@collab.test' },
      })
    ).id;
    strangerId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'stranger@collab.test' },
      })
    ).id;

    // إسناد إرشاد — شرط فتح المراسلة بين المرشد وهذا الطالب دون غيره
    await prisma.mentorStudent.create({ data: { mentorId, studentId } });

    // إعادة تسجيل الدخول بعد الترقية ليحمل الرمز الدور الجديد
    mentorToken = await loginWithOtp('mentor@collab.test', 'MentorPass123', codes);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  /** الدخول يمرّ ببوّابة رمز التحقق المفعّلة افتراضياً لغير المدير. */
  async function loginWithOtp(
    email: string,
    password: string,
    codes: Map<string, string>,
  ): Promise<string> {
    await http().post('/api/auth/login').send({ email, password }).expect(200);
    const code = codes.get(email);
    if (!code) throw new Error(`لم يصل رمز دخول إلى ${email}`);
    const res = await http()
      .post('/api/auth/verify-otp')
      .send({ email, code, purpose: 'LOGIN' })
      .expect(200);
    return unwrap<{ accessToken: string }>(res.body).accessToken;
  }

  const auth = (req: request.Test, token: string) =>
    req.set('Authorization', `Bearer ${token}`);

  // ══════════════════════════ الجلسات المباشرة ══════════════════════════

  let slotId = '';
  let sessionId = '';

  it('ينشئ المرشد فتحة توفّر في تقويمه', async () => {
    const res = await auth(http().post('/api/sessions/schedule'), mentorToken)
      .send({
        title: 'استشارة فردية',
        startAt: hourFromNow(24),
        endAt: hourFromNow(25),
        meetingUrl: 'https://meet.etra.test/room-1',
      })
      .expect(201);
    slotId = unwrap<{ id: string }>(res.body).id;
  });

  it('يرفض فتحة تبدأ في الماضي', async () => {
    await auth(http().post('/api/sessions/schedule'), mentorToken)
      .send({
        title: 'موعد منتهٍ',
        startAt: hourFromNow(-5),
        endAt: hourFromNow(-4),
      })
      .expect(400);
  });

  it('يرفض فتحة نهايتها قبل بدايتها', async () => {
    await auth(http().post('/api/sessions/schedule'), mentorToken)
      .send({ title: 'مقلوبة', startAt: hourFromNow(30), endAt: hourFromNow(29) })
      .expect(400);
  });

  it('يمنع الطالب من إنشاء فتحة في تقويم المرشد', async () => {
    await auth(http().post('/api/sessions/schedule'), studentToken)
      .send({ title: 'تسلل', startAt: hourFromNow(40), endAt: hourFromNow(41) })
      .expect(403);
  });

  it('يعرض الفتحة ضمن المواعيد الشاغرة للطالب', async () => {
    const res = await auth(http().get('/api/sessions/slots'), studentToken).expect(
      200,
    );
    const slots = unwrap<Array<{ id: string }>>(res.body);
    expect(slots.map((s) => s.id)).toContain(slotId);
  });

  it('يحجز الطالب الفتحة فتصير جلسة فردية', async () => {
    const res = await auth(http().post('/api/sessions/book'), studentToken)
      .send({ scheduleId: slotId, goals: 'مراجعة مشروع التخرج' })
      .expect(201);
    const session = unwrap<{ id: string; kind: string; capacity: number }>(res.body);
    sessionId = session.id;
    expect(session.kind).toBe('ONE_ON_ONE');
    expect(session.capacity).toBe(1);
  });

  it('يمنع القاعدةُ حجز الفتحة نفسها مرتين', async () => {
    // القيد @unique على scheduleId — لا فحص تطبيقي وحده
    await auth(http().post('/api/sessions/book'), strangerToken)
      .send({ scheduleId: slotId })
      .expect(409);
  });

  it('تختفي الفتحة المحجوزة من قائمة الشواغر', async () => {
    const res = await auth(http().get('/api/sessions/slots'), strangerToken).expect(
      200,
    );
    expect(unwrap<Array<{ id: string }>>(res.body).map((s) => s.id)).not.toContain(
      slotId,
    );
  });

  it('يمنع غير المشارك من رؤية تفاصيل الجلسة', async () => {
    await auth(http().get(`/api/sessions/${sessionId}`), strangerToken).expect(403);
  });

  it('يرى الطالب والمرشد الجلسة', async () => {
    await auth(http().get(`/api/sessions/${sessionId}`), studentToken).expect(200);
    await auth(http().get(`/api/sessions/${sessionId}`), mentorToken).expect(200);
  });

  it('يمنع المرشد من حذف فتحة عليها جلسة قائمة', async () => {
    await auth(http().delete(`/api/sessions/schedule/${slotId}`), mentorToken).expect(
      400,
    );
  });

  it('يضيف المرشد أهداف الجلسة ومهامها', async () => {
    const res = await auth(
      http().post(`/api/sessions/${sessionId}/action-items`),
      mentorToken,
    )
      .send({ text: 'تجهيز مستودع المشروع' })
      .expect(201);
    const item = unwrap<{ id: string; order: number }>(res.body);
    expect(item.order).toBe(0);

    await auth(http().patch(`/api/sessions/action-items/${item.id}`), mentorToken)
      .send({ done: true })
      .expect(200);
  });

  it('يمنع الطالب من تعديل مهام الجلسة', async () => {
    await auth(
      http().post(`/api/sessions/${sessionId}/action-items`),
      studentToken,
    )
      .send({ text: 'مهمة من طالب' })
      .expect(403);
  });

  it('ينهي المرشد الجلسة بملخّص وحضور فيُشعَر الطالب', async () => {
    await auth(http().post(`/api/sessions/${sessionId}/complete`), mentorToken)
      .send({
        summary: 'راجعنا هيكل المشروع واتفقنا على الخطوات التالية.',
        attendance: { [studentId]: true },
      })
      .expect(201);

    const participant = await prisma.sessionParticipant.findFirstOrThrow({
      where: { sessionId, studentId },
    });
    expect(participant.attended).toBe(true);

    const notifications = await prisma.notification.findMany({
      where: { userId: studentId, title: 'ملخّص الجلسة جاهز' },
    });
    expect(notifications).toHaveLength(1);
  });

  it('يدير المرشد جلسة جماعية بسعة محدودة', async () => {
    const created = await auth(http().post('/api/sessions'), mentorToken)
      .send({
        title: 'ورشة الأمن السيبراني',
        kind: 'GROUP',
        capacity: 1,
        startAt: hourFromNow(48),
        endAt: hourFromNow(50),
      })
      .expect(201);
    const groupId = unwrap<{ id: string; capacity: number }>(created.body).id;
    // سعة ١ لجلسة جماعية تُرفع تلقائياً إلى مقعدين
    expect(unwrap<{ capacity: number }>(created.body).capacity).toBe(2);

    await auth(http().post(`/api/sessions/${groupId}/join`), studentToken)
      .send({})
      .expect(201);
    // انضمام مكرر
    await auth(http().post(`/api/sessions/${groupId}/join`), studentToken)
      .send({})
      .expect(409);

    await auth(http().post(`/api/sessions/${groupId}/join`), strangerToken)
      .send({})
      .expect(201);

    // امتلأت المقاعد — أي محاولة أخرى تُرفض
    await prisma.liveSession.update({
      where: { id: groupId },
      data: { capacity: 2 },
    });
    const third = await registerThirdStudent();
    await auth(http().post(`/api/sessions/${groupId}/join`), third)
      .send({})
      .expect(409);
  });

  async function registerThirdStudent(): Promise<string> {
    const codes = await captureOtpCodes(app);
    return registerAndVerify(http, codes, {
      fullName: 'طالب ثالث',
      email: 'third@collab.test',
      password: 'ThirdPass123',
    });
  }

  // ═════════════════════════════ المجتمع ═════════════════════════════

  let categoryId = '';
  let spaceId = '';
  let threadId = '';
  let replyId = '';

  it('ينشئ المدير فئة والمستخدم العادي ممنوع', async () => {
    const res = await auth(http().post('/api/community/categories'), adminToken)
      .send({ name: 'تطوير الويب', slug: 'web-dev' })
      .expect(201);
    categoryId = unwrap<{ id: string }>(res.body).id;

    await auth(http().post('/api/community/categories'), studentToken)
      .send({ name: 'فئة مهرّبة', slug: 'sneaky' })
      .expect(403);
  });

  it('يرفض slug مكرراً', async () => {
    await auth(http().post('/api/community/categories'), adminToken)
      .send({ name: 'مكرر', slug: 'web-dev' })
      .expect(409);
  });

  it('يعيد الفئة حقل الترتيب الذي تعتمده شاشة الأدمن', async () => {
    const res = await auth(http().get('/api/community/categories'), adminToken).expect(
      200,
    );
    const rows = unwrap<Array<{ id: string; order: number; isActive: boolean }>>(
      res.body,
    );
    const created = rows.find((c) => c.id === categoryId);
    expect(created?.order).toBe(0);
    expect(created?.isActive).toBe(true);
  });

  it('يعدّل المدير اسم الفئة وترتيبها ويرفض slug مأخوذاً', async () => {
    const other = await auth(http().post('/api/community/categories'), adminToken)
      .send({ name: 'أمن سيبراني', slug: 'security', order: 5 })
      .expect(201);
    const otherId = unwrap<{ id: string }>(other.body).id;

    await auth(http().patch(`/api/community/categories/${categoryId}`), adminToken)
      .send({ name: 'تطوير الويب والواجهات', order: 2 })
      .expect(200);

    // نقل slug فئة إلى أخرى قائمة يجب أن يُرفض لا أن يُنشئ تعارضاً صامتاً
    await auth(http().patch(`/api/community/categories/${categoryId}`), adminToken)
      .send({ slug: 'security' })
      .expect(409);

    // لكن إبقاء الـslug كما هو على الفئة نفسها ليس تعارضاً
    await auth(http().patch(`/api/community/categories/${categoryId}`), adminToken)
      .send({ slug: 'web-dev', name: 'تطوير الويب' })
      .expect(200);

    await auth(http().delete(`/api/community/categories/${otherId}`), adminToken).expect(
      200,
    );
  });

  it('الفئة المعطّلة تختفي عن الطالب ويراها المدير، ولا تقبل نشراً', async () => {
    const created = await auth(http().post('/api/community/categories'), adminToken)
      .send({ name: 'مؤرشفة', slug: 'archived', isActive: false })
      .expect(201);
    const archivedId = unwrap<{ id: string }>(created.body).id;

    const asAdminList = await auth(
      http().get('/api/community/categories'),
      adminToken,
    ).expect(200);
    expect(
      unwrap<Array<{ id: string }>>(asAdminList.body).map((c) => c.id),
    ).toContain(archivedId);

    const asStudentList = await auth(
      http().get('/api/community/categories'),
      studentToken,
    ).expect(200);
    expect(
      unwrap<Array<{ id: string }>>(asStudentList.body).map((c) => c.id),
    ).not.toContain(archivedId);

    await auth(http().post('/api/community/threads'), studentToken)
      .send({
        categoryId: archivedId,
        title: 'محاولة نشر في فئة معطّلة',
        body: 'نصّ طويل بما يكفي لتجاوز الحد الأدنى.',
      })
      .expect(400);

    await auth(http().delete(`/api/community/categories/${archivedId}`), adminToken).expect(
      200,
    );
  });

  it('الفئة المحذوفة تختفي عن الجميع ولا تقبل نشراً', async () => {
    const created = await auth(http().post('/api/community/categories'), adminToken)
      .send({ name: 'للحذف', slug: 'to-delete' })
      .expect(201);
    const doomedId = unwrap<{ id: string }>(created.body).id;

    await auth(http().delete(`/api/community/categories/${doomedId}`), adminToken).expect(
      200,
    );

    const list = await auth(http().get('/api/community/categories'), adminToken).expect(
      200,
    );
    expect(unwrap<Array<{ id: string }>>(list.body).map((c) => c.id)).not.toContain(
      doomedId,
    );

    await auth(http().post('/api/community/threads'), studentToken)
      .send({
        categoryId: doomedId,
        title: 'نشر في فئة محذوفة',
        body: 'نصّ طويل بما يكفي لتجاوز الحد الأدنى.',
      })
      .expect(404);

    // الـslug يتحرّر بعد الحذف فيمكن إعادة استعماله
    await auth(http().post('/api/community/categories'), adminToken)
      .send({ name: 'إعادة استخدام', slug: 'to-delete' })
      .expect(201);
  });

  /**
   * المجتمع مقصور على مشتركي المعسكرات (`community-access.ts`): لكل معسكر
   * مساحته يدخلها من فيه ومرشده والإدارة، والفئات العامة القديمة أرشيف لا
   * يُنشر فيه. فمواضيع ما بعدها تُنشر في مساحة معسكرٍ فيه الطالب والغريب معاً.
   */
  it('يفتح المعسكر مساحته لمشتركيه ويحجبها عن غيرهم', async () => {
    const bootcamp = await prisma.course.create({
      data: {
        title: 'معسكر الواجهات',
        slug: 'frontend-bootcamp',
        kind: 'BOOTCAMP',
        status: 'PUBLISHED',
        mentorId,
      },
    });
    await prisma.enrollment.createMany({
      data: [
        { courseId: bootcamp.id, studentId, status: 'ACTIVE' },
        { courseId: bootcamp.id, studentId: strangerId, status: 'ACTIVE' },
      ],
    });

    // المساحة تُنشأ عند أول دخول للقائمة — لا مسار إنشاء يدوي لمساحة معسكر
    const list = await auth(
      http().get('/api/community/categories'),
      studentToken,
    ).expect(200);
    const space = await prisma.forumCategory.findFirstOrThrow({
      where: { courseId: bootcamp.id },
    });
    spaceId = space.id;
    expect(unwrap<Array<{ id: string }>>(list.body).map((c) => c.id)).toContain(
      spaceId,
    );

    // ومن ليس في المعسكر لا يراها ولا ينشر فيها — و«غير موجودة» لا «ممنوع»
    const codes = await captureOtpCodes(app);
    const outsiderToken = await registerAndVerify(http, codes, {
      fullName: 'طالب خارج المعسكر',
      email: 'outsider@collab.test',
      password: 'OutsiderPass123',
    });
    const outsiderList = await auth(
      http().get('/api/community/categories'),
      outsiderToken,
    ).expect(200);
    expect(
      unwrap<Array<{ id: string }>>(outsiderList.body).map((c) => c.id),
    ).not.toContain(spaceId);
    await auth(http().post('/api/community/threads'), outsiderToken)
      .send({
        categoryId: spaceId,
        title: 'موضوع من خارج المعسكر',
        body: 'نصّ طويل بما يكفي لتجاوز الحد الأدنى.',
      })
      .expect(404);
  });

  it('ينشر الطالب موضوعاً', async () => {
    const res = await auth(http().post('/api/community/threads'), studentToken)
      .send({
        categoryId: spaceId,
        title: 'كيف أبدأ في تعلم React؟',
        body: 'أبحث عن مسار عملي للبدء في تطوير الواجهات.',
      })
      .expect(201);
    threadId = unwrap<{ id: string }>(res.body).id;
  });

  it('يرفض فلتر الكلمات نصاً محظوراً في المجتمع', async () => {
    // القائمة نفسها المستعملة في تعليقات المدونة
    await auth(http().put('/api/moderation/admin/banned-words'), adminToken)
      .send({ words: ['كلمةسيئة'] })
      .expect(200);

    await auth(http().post('/api/community/threads'), studentToken)
      .send({
        categoryId: spaceId,
        title: 'عنوان فيه كلمةسيئة هنا',
        body: 'نصّ الموضوع الطويل بما يكفي للتحقق.',
      })
      .expect(400);

    await auth(http().put('/api/moderation/admin/banned-words'), adminToken)
      .send({ words: [] })
      .expect(200);
  });

  it('يردّ مستخدم آخر ويُشعَر صاحب الموضوع ويرتفع العدّاد', async () => {
    const res = await auth(
      http().post(`/api/community/threads/${threadId}/replies`),
      strangerToken,
    )
      .send({ body: 'ابدأ بأساسيات JavaScript ثم انتقل إلى React.' })
      .expect(201);
    replyId = unwrap<{ id: string }>(res.body).id;

    const thread = await prisma.forumThread.findUniqueOrThrow({
      where: { id: threadId },
    });
    expect(thread.replyCount).toBe(1);
    expect(thread.lastReplyAt).not.toBeNull();

    const notifications = await prisma.notification.findMany({
      where: { userId: studentId, title: 'ردّ جديد على موضوعك' },
    });
    expect(notifications).toHaveLength(1);
  });

  it('يمنع تعديل ردّ لا يملكه المستخدم', async () => {
    await auth(http().patch(`/api/community/replies/${replyId}`), studentToken)
      .send({ body: 'محاولة تعديل ردّ غيري' })
      .expect(403);
  });

  it('يعتمد صاحب الموضوع الإجابة ويُشعَر كاتبها', async () => {
    await auth(http().post(`/api/community/replies/${replyId}/accept`), studentToken)
      .expect(201);

    const reply = await prisma.forumReply.findUniqueOrThrow({
      where: { id: replyId },
    });
    expect(reply.isAnswer).toBe(true);

    const notifications = await prisma.notification.findMany({
      where: { userId: strangerId, title: 'اعتُمدت إجابتك' },
    });
    expect(notifications).toHaveLength(1);
  });

  it('يمنع غير صاحب الموضوع من اعتماد الإجابة', async () => {
    await auth(http().post(`/api/community/replies/${replyId}/accept`), strangerToken)
      .expect(403);
  });

  it('يقفل المدير الموضوع فتُرفض الردود الجديدة', async () => {
    await auth(
      http().patch(`/api/community/threads/${threadId}/moderate`),
      adminToken,
    )
      .send({ status: 'LOCKED', isPinned: true })
      .expect(200);

    await auth(
      http().post(`/api/community/threads/${threadId}/replies`),
      strangerToken,
    )
      .send({ body: 'ردّ بعد الإقفال' })
      .expect(403);
  });

  it('يُخفي المدير الموضوع فيختفي عن الجميع إلا عنه', async () => {
    await auth(
      http().patch(`/api/community/threads/${threadId}/moderate`),
      adminToken,
    )
      .send({ status: 'HIDDEN' })
      .expect(200);

    await auth(http().get(`/api/community/threads/${threadId}`), strangerToken).expect(
      404,
    );
    await auth(http().get(`/api/community/threads/${threadId}`), adminToken).expect(
      200,
    );
    // صاحب الموضوع يبقى قادراً على رؤيته
    await auth(http().get(`/api/community/threads/${threadId}`), studentToken).expect(
      200,
    );

    const list = await auth(http().get('/api/community/threads'), strangerToken).expect(
      200,
    );
    const items = unwrap<{ items: Array<{ id: string }> }>(list.body).items;
    expect(items.map((t) => t.id)).not.toContain(threadId);
  });

  it('لا تُحتسب مشاهدة صاحب الموضوع لموضوعه', async () => {
    const before = await prisma.forumThread.findUniqueOrThrow({
      where: { id: threadId },
    });
    await auth(http().get(`/api/community/threads/${threadId}`), studentToken).expect(
      200,
    );
    const after = await prisma.forumThread.findUniqueOrThrow({
      where: { id: threadId },
    });
    expect(after.viewCount).toBe(before.viewCount);
  });

  // ════════════════════════════ المحادثات ════════════════════════════

  let conversationId = '';

  it('يمنع الطالب من مراسلة طالب آخر', async () => {
    await auth(http().post('/api/chat/conversations'), studentToken)
      .send({ userId: strangerId })
      .expect(403);
  });

  it('يمنع مراسلة النفس', async () => {
    await auth(http().post('/api/chat/conversations'), studentToken)
      .send({ userId: studentId })
      .expect(403);
  });

  it('يفتح الطالب محادثة مع مرشده ويرسل رسالة', async () => {
    const res = await auth(http().post('/api/chat/conversations'), studentToken)
      .send({ userId: mentorId, message: 'سلام، عندي سؤال عن الواجب.' })
      .expect(201);
    conversationId = unwrap<{ id: string }>(res.body).id;

    const messages = await prisma.message.findMany({ where: { conversationId } });
    expect(messages).toHaveLength(1);
  });

  it('يعيد استعمال المحادثة القائمة بدل إنشاء نسخة ثانية', async () => {
    const res = await auth(http().post('/api/chat/conversations'), studentToken)
      .send({ userId: mentorId })
      .expect(201);
    expect(unwrap<{ id: string }>(res.body).id).toBe(conversationId);

    const count = await prisma.conversation.count();
    expect(count).toBe(1);
  });

  it('يمنع طرفاً ثالثاً من قراءة المحادثة', async () => {
    await auth(
      http().get(`/api/chat/conversations/${conversationId}`),
      strangerToken,
    ).expect(403);
    await auth(
      http().get(`/api/chat/conversations/${conversationId}/messages`),
      strangerToken,
    ).expect(403);
  });

  it('لا يقرأ المدير محادثة ليس طرفاً فيها', async () => {
    // صلاحية إدارية لا تعني قراءة رسائل خاصة بين طرفين
    await auth(
      http().get(`/api/chat/conversations/${conversationId}`),
      adminToken,
    ).expect(403);
  });

  it('يحسب غير المقروء للمستقبِل لا للمرسِل', async () => {
    const mentorList = await auth(http().get('/api/chat/conversations'), mentorToken)
      .expect(200);
    const forMentor = unwrap<Array<{ id: string; unreadCount: number }>>(
      mentorList.body,
    ).find((c) => c.id === conversationId);
    expect(forMentor?.unreadCount).toBe(1);

    const studentList = await auth(
      http().get('/api/chat/conversations'),
      studentToken,
    ).expect(200);
    const forStudent = unwrap<Array<{ id: string; unreadCount: number }>>(
      studentList.body,
    ).find((c) => c.id === conversationId);
    expect(forStudent?.unreadCount).toBe(0);
  });

  it('يصفّر العدّاد بعد تعليم المحادثة مقروءة', async () => {
    await auth(
      http().patch(`/api/chat/conversations/${conversationId}/read`),
      mentorToken,
    ).expect(200);

    const res = await auth(http().get('/api/chat/conversations'), mentorToken).expect(
      200,
    );
    const row = unwrap<Array<{ id: string; unreadCount: number }>>(res.body).find(
      (c) => c.id === conversationId,
    );
    expect(row?.unreadCount).toBe(0);
  });

  it('يسمح للطالب بمراسلة المدير مباشرة', async () => {
    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: 'owner@collab.test' },
    });
    await auth(http().post('/api/chat/conversations'), studentToken)
      .send({ userId: admin.id, message: 'أحتاج مساعدة في الدفع.' })
      .expect(201);
  });


  it('admin oversight reads all conversations without joining or marking read', async () => {
    const before = await prisma.conversationParticipant.findMany({ where: { conversationId } });
    const list = await auth(http().get('/api/chat/admin/conversations'), adminToken).expect(200);
    expect(unwrap<{ items: Array<{ id: string }> }>(list.body).items.map((c) => c.id)).toContain(conversationId);
    const detail = await auth(http().get(`/api/chat/admin/conversations/${conversationId}`), adminToken).expect(200);
    expect(unwrap<{ items: Array<{ body: string }> }>(detail.body).items[0]?.body).toBe('سلام، عندي سؤال عن الواجب.');
    expect(await prisma.conversationParticipant.findMany({ where: { conversationId } })).toEqual(before);
  });

  it('rejects students, mentors and anonymous users from oversight endpoints', async () => {
    for (const token of [studentToken, mentorToken, strangerToken]) {
      await auth(http().get('/api/chat/admin/conversations'), token).expect(403);
      await auth(http().get(`/api/chat/admin/conversations/${conversationId}`), token).expect(403);
    }
    await http().get('/api/chat/admin/conversations').expect(401);
  });

  it('supports search and rejects invalid oversight query parameters', async () => {
    const res = await auth(http().get('/api/chat/admin/conversations').query({ search: 'سؤال عن الواجب' }), adminToken).expect(200);
    expect(unwrap<{ total: number }>(res.body).total).toBe(1);
    for (const query of [{ page: 0 }, { page: 'bad' }, { status: 'invalid' }]) {
      await auth(http().get('/api/chat/admin/conversations').query(query), adminToken).expect(400);
    }
    await auth(http().get('/api/chat/admin/conversations/not-a-uuid'), adminToken).expect(400);
    await auth(http().get('/api/chat/admin/conversations/00000000-0000-4000-8000-000000000000'), adminToken).expect(404);
  });

  it('paginates archived messages and keeps them hidden from ordinary chat', async () => {
    const archived = await prisma.conversation.create({
      data: { deletedAt: new Date(), participants: { create: [{ userId: mentorId }, { userId: studentId }] } },
    });
    await prisma.message.createMany({ data: Array.from({ length: 51 }, (_, i) => ({
      conversationId: archived.id, senderId: mentorId, body: `archived-${i}`, deletedAt: new Date(),
    })) });
    const first = await auth(http().get(`/api/chat/admin/conversations/${archived.id}`), adminToken).expect(200);
    const second = await auth(http().get(`/api/chat/admin/conversations/${archived.id}?page=2`), adminToken).expect(200);
    const a = unwrap<{ items: Array<{ id: string; deletedAt: string }>; total: number }>(first.body);
    const b = unwrap<{ items: Array<{ id: string }> }>(second.body);
    expect(a.total).toBe(51);
    expect(a.items).toHaveLength(50);
    expect(b.items).toHaveLength(1);
    expect(new Set([...a.items, ...b.items].map((m) => m.id)).size).toBe(51);
    expect(a.items.every((m) => m.deletedAt)).toBe(true);
    const filtered = await auth(http().get('/api/chat/admin/conversations?status=deleted'), adminToken).expect(200);
    expect(unwrap<{ items: Array<{ id: string }> }>(filtered.body).items.map((c) => c.id)).toContain(archived.id);
    await auth(http().get(`/api/chat/conversations/${archived.id}`), studentToken).expect(404);
  });

  it('leaves conversations without any message out of oversight', async () => {
    const empty = await prisma.conversation.create({
      data: { participants: { create: [{ userId: mentorId }, { userId: strangerId }] } },
    });
    for (const status of ['all', 'active']) {
      const res = await auth(http().get('/api/chat/admin/conversations').query({ status }), adminToken).expect(200);
      expect(unwrap<{ items: Array<{ id: string }> }>(res.body).items.map((c) => c.id)).not.toContain(empty.id);
    }
  });

  // ═══════════════════════ وسائط المحادثة (1.99.0) ═══════════════════════
  //
  // التخزين وحده مُحاكى (لا R2 محلياً): التذكرة والفحص والربط والصلاحيات
  // وكل SQL يعمل كما في الإنتاج.

  describe('وسائط المحادثة', () => {
    type Storage = {
      getUploadUrl: (...args: unknown[]) => Promise<string>;
      getObjectMetadata: (key: string) => Promise<{ contentLength: number; contentType: string }>;
      deleteObject: (key: string) => Promise<void>;
      getSignedReadUrl: (key: string, options: unknown) => Promise<string>;
    };
    const objects = new Map<string, { contentLength: number; contentType: string }>();
    const deleted: string[] = [];

    beforeAll(async () => {
      const { FILE_STORAGE } = await import('../src/modules/storage/providers/file-storage.interface');
      const storage = app.get<Storage>(FILE_STORAGE, { strict: false });
      storage.getUploadUrl = async () => 'https://r2.test/put?X-Amz-Signature=x';
      storage.getObjectMetadata = async (key) => {
        const found = objects.get(key);
        if (!found) throw new Error('NotFound');
        return found;
      };
      storage.deleteObject = async (key) => {
        deleted.push(key);
        objects.delete(key);
      };
      storage.getSignedReadUrl = async (key, options) =>
        `https://r2.test/${key}?signed=1&mode=${(options as { disposition?: { type: string } }).disposition?.type ?? 'inline'}`;
    });

    function ticket(token: string, body: Record<string, unknown> = {}) {
      return auth(http().post(`/api/chat/conversations/${conversationId}/attachments`), token).send({
        fileName: 'لقطة.jpg', contentType: 'image/jpeg', fileSize: 2048, width: 800, height: 600, ...body,
      });
    }

    async function uploaded(token: string, body: Record<string, unknown> = {}) {
      const res = await ticket(token, body).expect(201);
      const { attachmentId } = unwrap<{ attachmentId: string }>(res.body);
      const row = await prisma.chatAttachment.findUniqueOrThrow({ where: { id: attachmentId } });
      objects.set(row.storageKey, { contentLength: row.size, contentType: row.contentType });
      return row;
    }

    it('لا تذكرة رفع لغير أطراف المحادثة، ولا لنوع غير مدعوم', async () => {
      await ticket(strangerToken).expect(403);
      await ticket(studentToken, { contentType: 'image/svg+xml', fileName: 'x.svg' }).expect(400);
      await ticket(studentToken, { contentType: 'video/mp4', fileSize: 500 * 1024 * 1024 }).expect(400);
      expect(await prisma.chatAttachment.count()).toBe(0);
    });

    it('رسالة صور بلا نصّ تُرسل وتصل للمرشد بروابط موقّعة بلا مفتاح التخزين', async () => {
      const one = await uploaded(studentToken);
      const two = await uploaded(studentToken, { contentType: 'video/mp4', fileName: 'شرح.mp4', fileSize: 9000, durationMs: 4200 });
      expect(one.storageKey).toMatch(new RegExp(`^chat-media/${conversationId}/`));

      const sent = await auth(http().post(`/api/chat/conversations/${conversationId}/messages`), studentToken)
        .send({ body: '', attachmentIds: [one.id, two.id] })
        .expect(201);
      const message = unwrap<{ id: string; attachments: Array<Record<string, unknown>> }>(sent.body);
      expect(message.attachments.map((a) => a.kind)).toEqual(['IMAGE', 'VIDEO']);
      expect(message.attachments[1]).toMatchObject({ durationMs: 4200, fileName: 'شرح.mp4' });
      expect(JSON.stringify(sent.body)).not.toContain('storageKey');
      expect(String(message.attachments[0]!.downloadUrl)).toContain('mode=attachment');

      const linked = await prisma.chatAttachment.findMany({ where: { messageId: message.id } });
      expect(linked).toHaveLength(2);
      expect(linked.every((row) => row.attachedAt)).toBe(true);

      const list = await auth(http().get(`/api/chat/conversations/${conversationId}/messages`), mentorToken).expect(200);
      const latest = unwrap<Array<{ id: string; attachments: unknown[] }>>(list.body)[0];
      expect(latest?.id).toBe(message.id);
      expect(latest?.attachments).toHaveLength(2);

      const conversations = await auth(http().get('/api/chat/conversations'), mentorToken).expect(200);
      const row = unwrap<Array<{ id: string; messages: Array<{ attachments: Array<{ kind: string }> }> }>>(conversations.body)
        .find((c) => c.id === conversationId);
      expect(row?.messages[0]?.attachments.map((a) => a.kind)).toEqual(['IMAGE', 'VIDEO']);

      const detail = await auth(http().get(`/api/chat/admin/conversations/${conversationId}`), adminToken).expect(200);
      const reviewed = unwrap<{ items: Array<{ id: string; attachments: unknown[] }> }>(detail.body).items
        .find((m) => m.id === message.id);
      expect(reviewed?.attachments).toHaveLength(2);
      expect(JSON.stringify(detail.body)).not.toContain('storageKey');

      // المرفق لا يُرسل مرتين، ولا يُربط برسالة غيره.
      await auth(http().post(`/api/chat/conversations/${conversationId}/messages`), studentToken)
        .send({ body: 'مرة أخرى', attachmentIds: [one.id] })
        .expect(400);
    });

    it('لا يستعمل أحدٌ مرفقاً رفعه غيره', async () => {
      const mine = await uploaded(studentToken);
      await auth(http().post(`/api/chat/conversations/${conversationId}/messages`), mentorToken)
        .send({ body: 'سرقة', attachmentIds: [mine.id] })
        .expect(400);
      expect((await prisma.chatAttachment.findUniqueOrThrow({ where: { id: mine.id } })).messageId).toBeNull();
    });

    it('رفعٌ لم يصل بعد يُرفض بلا حذف، وملفٌ بنوع مخالف يُحذف', async () => {
      const pendingRes = await ticket(studentToken).expect(201);
      const pending = unwrap<{ attachmentId: string }>(pendingRes.body).attachmentId;
      await auth(http().post(`/api/chat/conversations/${conversationId}/messages`), studentToken)
        .send({ body: 'x', attachmentIds: [pending] })
        .expect(400);
      expect(await prisma.chatAttachment.count({ where: { id: pending } })).toBe(1);

      const forged = await uploaded(studentToken);
      objects.set(forged.storageKey, { contentLength: forged.size, contentType: 'text/html' });
      await auth(http().post(`/api/chat/conversations/${conversationId}/messages`), studentToken)
        .send({ body: 'x', attachmentIds: [forged.id] })
        .expect(400);
      expect(deleted).toContain(forged.storageKey);
      expect(await prisma.chatAttachment.count({ where: { id: forged.id } })).toBe(0);
    });

    it('إزالة مرفق من الدرج تخصّ صاحبه وحده', async () => {
      const mine = await uploaded(studentToken);
      await auth(http().delete(`/api/chat/attachments/${mine.id}`), mentorToken).expect(200);
      expect(await prisma.chatAttachment.count({ where: { id: mine.id } })).toBe(1);
      await auth(http().delete(`/api/chat/attachments/${mine.id}`), studentToken).expect(200);
      expect(await prisma.chatAttachment.count({ where: { id: mine.id } })).toBe(0);
      expect(deleted).toContain(mine.storageKey);
    });

    it('رسالة فارغة من النص والوسائط تُرفض', async () => {
      await auth(http().post(`/api/chat/conversations/${conversationId}/messages`), studentToken)
        .send({ body: '   ' })
        .expect(400);
    });
  });

  // محرر الأكواد (`/api/playground`) حُذف موديولُه في f62f4bc مع إسقاط
  // `unsafe-eval` من سياسة الأمن، فاختباراته حُذفت معه.
});
