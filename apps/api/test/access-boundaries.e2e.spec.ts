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
 * حدود الوصول بعد تغيّر العلاقة — تجارب المراجعة الخارجية الأربع (v1.5.0)
 * على قاعدة حقيقية وعبر HTTP:
 *
 * 1. سحب التسجيل يوقف الوصول لجلسات المعسكر كلها، لا المجدولة وحدها.
 * 2. نقل المرشد ينقل الجلسات القادمة، والماضية تبقى لمن قدّمها.
 * 3. المحادثة بعد انتهاء العلاقة للقراءة فقط.
 * 4. ملف الطالب عند المرشد مقيَّد بنطاق إرشاده.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn('[e2e] TEST_DATABASE_URL غير مضبوط — تُخطّى اختبارات حدود الوصول.');
}

describeE2E('حدود الوصول بعد تغيّر العلاقة (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;

  let adminToken = '';
  let mentorAToken = '';
  let mentorBToken = '';
  let studentToken = '';

  let mentorAId = '';
  let mentorBId = '';
  let mentorCId = '';
  let studentId = '';

  let courseAId = '';
  let courseCId = '';
  let enrollmentAId = '';
  let futureSessionId = '';
  let pastSessionId = '';
  let conversationId = '';

  const hoursFromNow = (hours: number) => new Date(Date.now() + hours * 3_600_000);
  const auth = (req: request.Test, token: string) =>
    req.set('Authorization', `Bearer ${token}`);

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
        email: 'owner@access.test',
        password: 'OwnerPass123',
        token: BOOTSTRAP_TOKEN,
      })
      .expect(201);
    adminToken = unwrap<{ accessToken: string }>(bootstrap.body).accessToken;

    for (const [name, email] of [
      ['المرشد الأول', 'mentor-a@access.test'],
      ['المرشد الثاني', 'mentor-b@access.test'],
      ['المرشد الثالث', 'mentor-c@access.test'],
    ] as const) {
      await registerAndVerify(http, codes, {
        fullName: name,
        email,
        password: 'MentorPass123',
      });
    }
    studentToken = await registerAndVerify(http, codes, {
      fullName: 'طالبة المعسكر',
      email: 'student@access.test',
      password: 'StudentPass123',
    });

    const promote = async (email: string) =>
      (await prisma.user.update({ where: { email }, data: { role: 'MENTOR' } })).id;
    mentorAId = await promote('mentor-a@access.test');
    mentorBId = await promote('mentor-b@access.test');
    mentorCId = await promote('mentor-c@access.test');
    studentId = (
      await prisma.user.findUniqueOrThrow({ where: { email: 'student@access.test' } })
    ).id;

    // معسكر المرشد الأول، ودورة أخرى يرشد فيها الثالث الطالبةَ نفسها.
    const courseA = await prisma.course.create({
      data: {
        title: 'معسكر الوصول',
        slug: 'access-bootcamp-a',
        kind: 'BOOTCAMP',
        status: 'PUBLISHED',
        price: 100,
        mentorId: mentorAId,
        startsAt: hoursFromNow(-72),
        endsAt: hoursFromNow(24 * 30),
      },
    });
    courseAId = courseA.id;
    const courseC = await prisma.course.create({
      data: {
        title: 'دورة مرشد آخر',
        slug: 'access-course-c',
        status: 'PUBLISHED',
        price: 100,
        mentorId: mentorCId,
      },
    });
    courseCId = courseC.id;

    enrollmentAId = (
      await prisma.enrollment.create({
        data: { studentId, courseId: courseAId, mentorId: mentorAId },
      })
    ).id;
    await prisma.enrollment.create({
      data: { studentId, courseId: courseC.id, mentorId: mentorCId },
    });

    const past = await prisma.liveSession.create({
      data: {
        mentorId: mentorAId,
        courseId: courseAId,
        title: 'الجلسة الأولى',
        kind: 'GROUP',
        capacity: 200,
        status: 'COMPLETED',
        startAt: hoursFromNow(-49),
        endAt: hoursFromNow(-48),
        summary: 'ملخّص خاص بالمشترين',
        recordingUrl: 'https://video.access.test/replay-1',
        participants: { create: { studentId, attended: true } },
      },
    });
    pastSessionId = past.id;
    const future = await prisma.liveSession.create({
      data: {
        mentorId: mentorAId,
        courseId: courseAId,
        title: 'الجلسة الثانية',
        kind: 'GROUP',
        capacity: 200,
        startAt: hoursFromNow(48),
        endAt: hoursFromNow(49),
        participants: { create: { studentId } },
      },
    });
    futureSessionId = future.id;

    const assignmentA = await prisma.assignment.create({
      data: { courseId: courseAId, title: 'واجب المعسكر' },
    });
    const assignmentC = await prisma.assignment.create({
      data: { courseId: courseC.id, title: 'واجب الدورة الأخرى' },
    });
    await prisma.assignmentSubmission.createMany({
      data: [
        {
          assignmentId: assignmentA.id,
          studentId,
          status: 'GRADED',
          score: 90,
          feedback: 'تعليق المرشد الأول',
          reviewedById: mentorAId,
        },
        {
          assignmentId: assignmentC.id,
          studentId,
          status: 'GRADED',
          score: 40,
          feedback: 'تعليق المرشد الثالث',
          reviewedById: mentorCId,
        },
      ],
    });

    mentorAToken = await loginWithOtp('mentor-a@access.test', codes);
    mentorBToken = await loginWithOtp('mentor-b@access.test', codes);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  async function loginWithOtp(email: string, codes: Map<string, string>) {
    await http()
      .post('/api/auth/login')
      .send({ email, password: 'MentorPass123' })
      .expect(200);
    const code = codes.get(email);
    if (!code) throw new Error(`لم يصل رمز دخول إلى ${email}`);
    const res = await http()
      .post('/api/auth/verify-otp')
      .send({ email, code, purpose: 'LOGIN' })
      .expect(200);
    return unwrap<{ accessToken: string }>(res.body).accessToken;
  }

  // ═══════════════════ ٤) ملف الطالب في حدود الإرشاد ═══════════════════

  it('ملف الطالب لا يكشف تسليمات مرشد آخر ولا دوراته', async () => {
    const res = await auth(
      http().get(`/api/users/mentor/students/${studentId}`),
      mentorAToken,
    ).expect(200);
    const detail = unwrap<{
      enrollments: Array<{ course: { title: string } }>;
      submissions: Array<{ assignment: { title: string }; feedback: string | null }>;
    }>(res.body);

    expect(detail.enrollments.map((e) => e.course.title)).toEqual(['معسكر الوصول']);
    expect(detail.submissions.map((s) => s.assignment.title)).toEqual(['واجب المعسكر']);
    expect(JSON.stringify(detail)).not.toContain('تعليق المرشد الثالث');
  });

  // ═══════════════════ ٢) نقل المرشد ينقل الجلسات القادمة ═══════════════════

  it('يفتح المرشد الأول محادثة مع طالبته قبل النقل', async () => {
    const res = await auth(http().post('/api/chat/conversations'), mentorAToken)
      .send({ userId: studentId, message: 'أهلاً بك في المعسكر' })
      .expect(201);
    const conversation = unwrap<{ id: string; canSend: boolean }>(res.body);
    conversationId = conversation.id;
    expect(conversation.canSend).toBe(true);
  });

  it('المعاينة تصف أثر النقل قبل الحفظ — للأدمن وحده', async () => {
    const res = await auth(
      http().get(`/api/courses/${courseAId}/mentor-handover/preview?mentorId=${mentorBId}`),
      adminToken,
    ).expect(200);
    expect(unwrap(res.body)).toMatchObject({
      changes: true,
      from: { id: mentorAId },
      to: { id: mentorBId },
      enrollments: { moving: 1, keptWithOtherMentor: 0 },
      sessions: { futureMoving: 1, pastStaying: 1 },
    });

    await auth(
      http().get(`/api/courses/${courseAId}/mentor-handover/preview?mentorId=${mentorBId}`),
      mentorAToken,
    ).expect(403);
  });

  it('الأدمن ينقل المعسكر: القادمة تنتقل والماضية تبقى', async () => {
    await auth(http().patch(`/api/courses/${courseAId}`), adminToken)
      .send({ mentorId: mentorBId })
      .expect(200);

    const [future, past, enrollment] = await Promise.all([
      prisma.liveSession.findUniqueOrThrow({ where: { id: futureSessionId } }),
      prisma.liveSession.findUniqueOrThrow({ where: { id: pastSessionId } }),
      prisma.enrollment.findUniqueOrThrow({ where: { id: enrollmentAId } }),
    ]);
    expect(future.mentorId).toBe(mentorBId);
    expect(past.mentorId).toBe(mentorAId);
    expect(enrollment.mentorId).toBe(mentorBId);
  });

  it('الجديد يدير الجلسة القادمة، والقديم يُرفض عليها', async () => {
    await auth(http().patch(`/api/sessions/${futureSessionId}`), mentorBToken)
      .send({ title: 'الجلسة الثانية — محدّثة' })
      .expect(200);
    await auth(http().patch(`/api/sessions/${futureSessionId}`), mentorAToken)
      .send({ title: 'محاولة القديم' })
      .expect(403);
  });

  it('القديم يبقى قادراً على نشر تسجيل جلسة قدّمها', async () => {
    await auth(http().put(`/api/sessions/${pastSessionId}/recording`), mentorAToken)
      .send({ recordingUrl: 'https://video.access.test/replay-1-hd' })
      .expect(200);
  });

  // ═══════════════════ ٣) المحادثة للقراءة فقط ═══════════════════

  it('المرشد السابق لا يرسل بعد النقل، والسجلّ يبقى مقروءاً', async () => {
    const send = await auth(
      http().post(`/api/chat/conversations/${conversationId}/messages`),
      mentorAToken,
    )
      .send({ body: 'رسالة بعد انتهاء العلاقة' })
      .expect(403);
    expect(JSON.stringify(send.body)).toContain('للقراءة فقط');

    const list = await auth(http().get('/api/chat/conversations'), mentorAToken).expect(200);
    const row = unwrap<Array<{ id: string; canSend: boolean }>>(list.body).find(
      (c) => c.id === conversationId,
    );
    expect(row?.canSend).toBe(false);

    const messages = await auth(
      http().get(`/api/chat/conversations/${conversationId}/messages`),
      mentorAToken,
    ).expect(200);
    expect(unwrap<unknown[]>(messages.body)).toHaveLength(1);

    const studentView = await auth(
      http().get(`/api/chat/conversations/${conversationId}`),
      studentToken,
    ).expect(200);
    expect(unwrap<{ canSend: boolean }>(studentView.body).canSend).toBe(false);
  });

  // ═══════════════════ ١) سحب التسجيل يوقف الوصول كلّه ═══════════════════

  it('قبل السحب: الطالبة ترى الجلسة الماضية بملخّصها', async () => {
    await auth(http().get(`/api/sessions/${pastSessionId}`), studentToken).expect(200);
  });

  it('بعد السحب: لا جلسة ماضية ولا في القائمة — والحضور يبقى للتاريخ', async () => {
    await auth(
      http().post(
        `/api/courses/bootcamps/${courseAId}/admin/participants/${enrollmentAId}/revoke`,
      ),
      adminToken,
    )
      .send({ reason: 'اختبار حدود الوصول' })
      .expect((res) => expect(res.status).toBeLessThan(300));

    await auth(http().get(`/api/sessions/${pastSessionId}`), studentToken).expect(403);

    const mine = await auth(http().get('/api/sessions/mine?scope=all'), studentToken).expect(
      200,
    );
    const ids = unwrap<Array<{ id: string }>>(mine.body).map((s) => s.id);
    expect(ids).not.toContain(pastSessionId);
    expect(ids).not.toContain(futureSessionId);

    // صفّ الحضور باقٍ: الحارس هو المانع لا الحذف.
    const row = await prisma.sessionParticipant.findUnique({
      where: { sessionId_studentId: { sessionId: pastSessionId, studentId } },
    });
    expect(row?.attended).toBe(true);
  });

  it('إسناد معسكر بعينه لا يمنح ملف الطالب الشامل، ويتيح مراجعة واجباته', async () => {
    const assigned = await auth(http().post(`/api/users/${studentId}/assign-mentor`), adminToken)
      .send({ mentorId: mentorAId, courseId: courseCId }).expect(201);
    expect(unwrap<{ assignment: unknown }>(assigned.body).assignment).toBeNull();
    expect(await prisma.mentorStudent.count({ where: { mentorId: mentorAId, studentId } })).toBe(0);

    const detail = unwrap<{ enrollments: Array<{ course: { id: string } }> }>(
      (await auth(http().get(`/api/users/mentor/students/${studentId}`), mentorAToken).expect(200)).body,
    );
    expect(detail.enrollments.map((e) => e.course.id)).toEqual([courseCId]);

    const assignment = await prisma.assignment.create({ data: { courseId: courseCId, title: 'مهمة الإسناد الخاص' } });
    const submission = await prisma.assignmentSubmission.create({
      data: { assignmentId: assignment.id, studentId, status: 'SUBMITTED' },
    });
    const pending = unwrap<{ items: Array<{ id: string }> }>(
      (await auth(http().get('/api/assignments/submissions/pending'), mentorAToken).expect(200)).body,
    );
    expect(pending.items.map((s) => s.id)).toContain(submission.id);
  });
});
