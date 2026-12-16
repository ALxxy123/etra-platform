import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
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
 * مركز تسليمات المرشد (1.105.0) على قاعدة حقيقية وعبر HTTP — المسار الذي
 * علق فيه طالب معسكر التصميم: مشروعٌ قُيّم فاختفى من لوحة المرشد، فلا تعديل
 * ولا إعادة فتح إلا عبر الإدارة.
 *
 * يغطّي: الظهور بعد التقييم، التعديل بسبب وسجلّ، إعادة الفتح لطالب واحد،
 * إعادة التسليم والتقييم، حدود الصلاحيات، السباق المتزامن، الشهادة الصادرة،
 * البحث والتصفية والترقيم، ثبات السجلّ، والبيانات السابقة للتحديث.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn('[e2e] TEST_DATABASE_URL غير مضبوط — يُتخطّى اختبار مركز التسليمات.');
}

type ListResult = {
  items: Array<{
    id: string;
    status: string;
    score: number | null;
    version: number;
    attempt: number;
    certificatePassed: boolean | null;
    student: { fullName: string };
  }>;
  total: number;
  totalPages: number;
  counts: Record<'ALL' | 'PENDING' | 'REVIEWED' | 'GRADED' | 'RETURNED', number>;
};

describeE2E('مركز تسليمات المرشد (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;

  let adminToken = '';
  let mentorToken = '';
  let otherMentorToken = '';
  let khalidToken = '';
  let saraToken = '';
  let khalidId = '';
  let saraId = '';
  let mentorId = '';
  let designCourseId = '';
  let otherCourseId = '';
  let projectId = '';
  let otherAssignmentId = '';
  let khalidSubmissionId = '';
  let saraSubmissionId = '';
  let khalidEnrollmentId = '';
  const projectDueAt = new Date(Date.now() - 2 * 86_400_000);
  /** درجة الفائز في سباق التزامن (أيّهما سبق: المرشد ٩٢ أو الأدمن ٩٣). */
  let winnerScore = 0;

  const auth = (req: request.Test, token: string) =>
    req.set('Authorization', `Bearer ${token}`);
  const list = async (token: string, query: string) =>
    unwrap<ListResult>(
      (
        await auth(http().get(`/api/assignments/submissions/review?${query}`), token).expect(200)
      ).body,
    );
  const versionOf = async (id: string) =>
    (await prisma.assignmentSubmission.findUniqueOrThrow({ where: { id } })).version;

  async function login(email: string, password: string, codes: Map<string, string>) {
    await http().post('/api/auth/login').send({ email, password }).expect(200);
    const code = codes.get(email);
    if (!code) throw new Error(`لم يصل رمز دخول إلى ${email}`);
    const res = await http()
      .post('/api/auth/verify-otp')
      .send({ email, code, purpose: 'LOGIN' })
      .expect(200);
    return unwrap<{ accessToken: string }>(res.body).accessToken;
  }

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);

    const bootstrap = await http()
      .post('/api/auth/bootstrap-admin')
      .send({ fullName: 'مالك المنصة', email: 'owner@review.test', password: 'OwnerPass123', token: BOOTSTRAP_TOKEN })
      .expect(201);
    adminToken = unwrap<{ accessToken: string }>(bootstrap.body).accessToken;

    for (const [name, email] of [
      ['مرشدة التصميم', 'mentor@review.test'],
      ['مرشد آخر', 'other-mentor@review.test'],
    ] as const) {
      await registerAndVerify(http, codes, { fullName: name, email, password: 'MentorPass123' });
    }
    khalidToken = await registerAndVerify(http, codes, { fullName: 'KHLID خالد', email: 'khalid@review.test', password: 'StudentPass123' });
    saraToken = await registerAndVerify(http, codes, { fullName: 'سارة', email: 'sara@review.test', password: 'StudentPass123' });

    mentorId = (await prisma.user.update({ where: { email: 'mentor@review.test' }, data: { role: 'MENTOR' } })).id;
    const otherMentorId = (await prisma.user.update({ where: { email: 'other-mentor@review.test' }, data: { role: 'MENTOR' } })).id;
    khalidId = (await prisma.user.findUniqueOrThrow({ where: { email: 'khalid@review.test' } })).id;
    saraId = (await prisma.user.findUniqueOrThrow({ where: { email: 'sara@review.test' } })).id;

    const design = await prisma.course.create({
      data: {
        title: 'معسكر التصميم الجرافيكي',
        slug: 'graphic-design-review',
        kind: 'BOOTCAMP',
        deliveryMode: 'RECORDED',
        status: 'PUBLISHED',
        price: 100,
        mentorId,
      },
    });
    designCourseId = design.id;
    const other = await prisma.course.create({
      data: { title: 'معسكر آخر', slug: 'other-review', kind: 'BOOTCAMP', status: 'PUBLISHED', price: 100, mentorId: otherMentorId },
    });
    otherCourseId = other.id;

    khalidEnrollmentId = (
      await prisma.enrollment.create({ data: { studentId: khalidId, courseId: designCourseId, mentorId } })
    ).id;
    await prisma.enrollment.create({ data: { studentId: saraId, courseId: designCourseId, mentorId } });
    // خالد مسجّل أيضاً في معسكر المرشد الآخر.
    await prisma.enrollment.create({ data: { studentId: khalidId, courseId: otherCourseId, mentorId: otherMentorId } });

    projectId = (
      await prisma.assignment.create({
        data: { courseId: designCourseId, title: 'المشروع النهائي: هوية بصرية', kind: 'PROJECT', isRequired: true, maxScore: 100, dueAt: projectDueAt },
      })
    ).id;
    otherAssignmentId = (
      await prisma.assignment.create({
        data: { courseId: otherCourseId, title: 'واجب المعسكر الآخر', kind: 'HOMEWORK', maxScore: 10 },
      })
    ).id;

    mentorToken = await login('mentor@review.test', 'MentorPass123', codes);
    otherMentorToken = await login('other-mentor@review.test', 'MentorPass123', codes);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('١) الطالب يسلّم مشروعه أول مرة ويُسجَّل الحدث', async () => {
    const khalid = await auth(http().post(`/api/assignments/${projectId}/submit`), khalidToken)
      .send({ content: 'النسخة الأولى', fileUrl: 'https://behance.net/khalid-v1' })
      .expect(201);
    khalidSubmissionId = unwrap<{ id: string }>(khalid.body).id;
    const sara = await auth(http().post(`/api/assignments/${projectId}/submit`), saraToken)
      .send({ content: 'مشروع سارة' })
      .expect(201);
    saraSubmissionId = unwrap<{ id: string }>(sara.body).id;
    await auth(http().post(`/api/assignments/${otherAssignmentId}/submit`), khalidToken)
      .send({ content: 'واجب في معسكر آخر' })
      .expect(201);

    const events = await prisma.assignmentSubmissionEvent.findMany({ where: { submissionId: khalidSubmissionId } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'SUBMITTED', toStatus: 'SUBMITTED', actorId: khalidId, attempt: 1 });
  });

  it('٢) المرشد يرى التسليمات بانتظار التقييم، والمرشد الآخر لا يراها', async () => {
    const pending = await list(mentorToken, 'tab=PENDING');
    expect(pending.counts.PENDING).toBe(2);
    expect(pending.items.map((i) => i.id).sort()).toEqual([khalidSubmissionId, saraSubmissionId].sort());

    // إسناد خالد للمرشد الآخر في معسكره لا يفتح تسليماته في معسكر التصميم.
    const foreign = await list(otherMentorToken, 'tab=ALL');
    expect(foreign.items.map((i) => i.id)).not.toContain(khalidSubmissionId);
    expect(foreign.total).toBe(1);
    await auth(http().get(`/api/assignments/submissions/${khalidSubmissionId}`), otherMentorToken).expect(403);
  });

  it('٣) التقييم ثم الظهور ضمن «تم التقييم النهائي» (لا يختفي بعد الآن)', async () => {
    await auth(http().patch(`/api/assignments/submissions/${khalidSubmissionId}/review`), mentorToken)
      .send({ score: 80, status: 'GRADED', certificatePassed: true, feedback: 'عمل متقن', expectedVersion: await versionOf(khalidSubmissionId) })
      .expect(200);
    await auth(http().patch(`/api/assignments/submissions/${saraSubmissionId}/review`), mentorToken)
      .send({ score: 88, status: 'GRADED', certificatePassed: true, expectedVersion: await versionOf(saraSubmissionId) })
      .expect(200);

    const graded = await list(mentorToken, 'tab=GRADED');
    expect(graded.items.map((i) => i.id)).toContain(khalidSubmissionId);
    expect(graded.counts).toMatchObject({ PENDING: 0, GRADED: 2, ALL: 2 });
  });

  it('٤) تعديل الدرجة بعد اعتمادها يلزمه سبب، ويحفظ القديم والجديد', async () => {
    const version = await versionOf(khalidSubmissionId);
    await auth(http().patch(`/api/assignments/submissions/${khalidSubmissionId}/review`), mentorToken)
      .send({ score: 90, status: 'GRADED', certificatePassed: true, expectedVersion: version })
      .expect(400);
    await auth(http().patch(`/api/assignments/submissions/${khalidSubmissionId}/review`), mentorToken)
      .send({ score: 90, status: 'GRADED', certificatePassed: true, feedback: 'عمل متقن', reason: 'أغفلتُ معيار الطباعة', expectedVersion: version })
      .expect(200);
    const updated = await prisma.assignmentSubmissionEvent.findFirstOrThrow({
      where: { submissionId: khalidSubmissionId, type: 'REVIEW_UPDATED' },
    });
    expect(updated.reason).toBe('أغفلتُ معيار الطباعة');
    expect(updated.actorId).toBe(mentorId);
    expect(updated.before).toMatchObject({ score: 80 });
    expect(updated.after).toMatchObject({ score: 90 });
  });

  it('٥) تعديل قرار الاجتياز في الاتجاهين، والدرجة فوق الحد مرفوضة', async () => {
    await auth(http().patch(`/api/assignments/submissions/${khalidSubmissionId}/review`), mentorToken)
      .send({ score: 101, status: 'GRADED', certificatePassed: true, reason: 'تجربة الحد', expectedVersion: await versionOf(khalidSubmissionId) })
      .expect(400);
    await auth(http().patch(`/api/assignments/submissions/${khalidSubmissionId}/review`), mentorToken)
      .send({ score: 60, status: 'GRADED', certificatePassed: false, reason: 'لم يستوفِ معيار الشبكة', expectedVersion: await versionOf(khalidSubmissionId) })
      .expect(200);
    expect((await prisma.assignmentSubmission.findUniqueOrThrow({ where: { id: khalidSubmissionId } })).certificatePassed).toBe(false);
    await auth(http().patch(`/api/assignments/submissions/${khalidSubmissionId}/review`), mentorToken)
      .send({ score: 90, status: 'GRADED', certificatePassed: true, reason: 'راجعتُ الملف المرفق كاملاً', expectedVersion: await versionOf(khalidSubmissionId) })
      .expect(200);
    const passed = await list(mentorToken, `tab=GRADED&decision=PASSED&courseId=${designCourseId}`);
    expect(passed.items.map((i) => i.id)).toContain(khalidSubmissionId);
  });

  it('٦) نسخة قديمة تُرفض بـ409، وطلبان متزامنان لا يُفقدان تقييماً', async () => {
    const version = await versionOf(khalidSubmissionId);
    await auth(http().patch(`/api/assignments/submissions/${khalidSubmissionId}/review`), mentorToken)
      .send({ score: 91, status: 'GRADED', certificatePassed: true, reason: 'نسخة قديمة', expectedVersion: version - 1 })
      .expect(409);

    const attempt = (score: number, token: string) =>
      auth(http().patch(`/api/assignments/submissions/${khalidSubmissionId}/review`), token).send({
        score,
        status: 'GRADED',
        certificatePassed: true,
        reason: `تزامن ${score}`,
        expectedVersion: version,
      });
    const results = await Promise.all([attempt(92, mentorToken), attempt(93, adminToken)]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    const row = await prisma.assignmentSubmission.findUniqueOrThrow({ where: { id: khalidSubmissionId } });
    expect(row.version).toBe(version + 1);
    winnerScore = row.score!;
    expect([92, 93]).toContain(winnerScore);
    const updates = await prisma.assignmentSubmissionEvent.count({
      where: { submissionId: khalidSubmissionId, reason: { startsWith: 'تزامن' } },
    });
    expect(updates).toBe(1);
  });

  it('٧) الطالب لا يعدّل درجته ولا يعيد فتح تسليمه', async () => {
    await auth(http().patch(`/api/assignments/submissions/${khalidSubmissionId}/review`), khalidToken)
      .send({ score: 100, status: 'GRADED', certificatePassed: true, reason: 'أنا أستحق' })
      .expect(403);
    await auth(http().post(`/api/assignments/submissions/${khalidSubmissionId}/reopen`), khalidToken)
      .send({ reason: 'أريد التعديل', expectedVersion: 0 })
      .expect(403);
    await auth(http().get('/api/assignments/submissions/review'), khalidToken).expect(403);
    // وإعادة التسليم بعد التقييم النهائي مقفلة.
    await auth(http().post(`/api/assignments/${projectId}/submit`), khalidToken)
      .send({ content: 'محاولة التفاف' })
      .expect(400);
  });

  it('٨) معاينة الأثر تعرض حكم الشهادة قبل وبعد', async () => {
    const res = await auth(http().post(`/api/assignments/submissions/${khalidSubmissionId}/impact`), mentorToken)
      .send({ action: 'REOPEN' })
      .expect(201);
    const preview = unwrap<{ impact: { before: { projectsPassed: number }; after: { projectsPassed: number } }; withdrawsCertificateBasis: boolean; blocked: string | null }>(res.body);
    expect(preview.withdrawsCertificateBasis).toBe(true);
    expect(preview.blocked).toBeNull();
    expect(preview.impact.before.projectsPassed).toBe(1);
    expect(preview.impact.after.projectsPassed).toBe(0);
  });

  it('٩) إعادة فتح التسليم لطالب واحد لا تمسّ زميله ولا موعد المهمة', async () => {
    const due = new Date(Date.now() + 5 * 86_400_000).toISOString();
    await auth(http().post(`/api/assignments/submissions/${khalidSubmissionId}/reopen`), mentorToken)
      .send({ reason: 'ألوان الهوية تحتاج تبايناً أعلى', instructions: 'أرفق ملف المصدر', resubmitDueAt: due, expectedVersion: await versionOf(khalidSubmissionId) })
      .expect(201);

    const khalid = await prisma.assignmentSubmission.findUniqueOrThrow({ where: { id: khalidSubmissionId } });
    expect(khalid).toMatchObject({ status: 'RETURNED', certificatePassed: false, reopenReason: 'ألوان الهوية تحتاج تبايناً أعلى', reopenedById: mentorId });
    expect(khalid.resubmitDueAt?.toISOString()).toBe(due);
    // التقييم السابق باقٍ على الصفّ وفي السجلّ.
    expect(khalid.score).toBe(winnerScore);

    const sara = await prisma.assignmentSubmission.findUniqueOrThrow({ where: { id: saraSubmissionId } });
    expect(sara).toMatchObject({ status: 'GRADED', certificatePassed: true, reopenReason: null });
    const assignment = await prisma.assignment.findUniqueOrThrow({ where: { id: projectId } });
    expect(assignment.dueAt?.toISOString()).toBe(projectDueAt.toISOString());

    const notice = await prisma.notification.findFirst({ where: { userId: khalidId, title: 'أُعيد فتح تسليمك' } });
    expect(notice?.message).toContain('ألوان الهوية تحتاج تبايناً أعلى');
    expect(await prisma.notification.count({ where: { userId: saraId, title: 'أُعيد فتح تسليمك' } })).toBe(0);

    const returned = await list(mentorToken, 'tab=RETURNED');
    expect(returned.items.map((i) => i.id)).toEqual([khalidSubmissionId]);
  });

  it('١٠) الطالب يرى السبب والتعليمات والموعد الجديد، ثم يعيد التسليم فيعود للطابور', async () => {
    const work = unwrap<Array<{ id: string; submission: { status: string; reopenReason: string | null; reopenInstructions: string | null; resubmitDueAt: string | null } | null }>>(
      (await auth(http().get('/api/assignments/my-work'), khalidToken).expect(200)).body,
    );
    const project = work.find((row) => row.id === projectId)!;
    expect(project.submission).toMatchObject({ status: 'RETURNED', reopenReason: 'ألوان الهوية تحتاج تبايناً أعلى', reopenInstructions: 'أرفق ملف المصدر' });
    expect(project.submission?.resubmitDueAt).toBeTruthy();

    await auth(http().post(`/api/assignments/${projectId}/submit`), khalidToken)
      .send({ content: 'النسخة الثانية', fileUrl: 'https://behance.net/khalid-v2' })
      .expect(201);
    const row = await prisma.assignmentSubmission.findUniqueOrThrow({ where: { id: khalidSubmissionId } });
    expect(row).toMatchObject({ status: 'SUBMITTED', attempt: 2, score: null, reopenReason: null, resubmitDueAt: null });

    const resubmitted = await prisma.assignmentSubmissionEvent.findFirstOrThrow({ where: { submissionId: khalidSubmissionId, type: 'RESUBMITTED' } });
    // النسخة السابقة وتقييمها لا يضيعان.
    expect(resubmitted.before).toMatchObject({ content: 'النسخة الأولى', fileUrl: 'https://behance.net/khalid-v1', score: winnerScore });
    expect(resubmitted.metadata).toMatchObject({ afterReopen: true });

    const pending = await list(mentorToken, 'tab=PENDING');
    expect(pending.items.find((i) => i.id === khalidSubmissionId)?.attempt).toBe(2);
  });

  it('١١) تقييم النسخة المعدّلة، والسجلّ الكامل بالترتيب وأسماء المنفّذين', async () => {
    await auth(http().patch(`/api/assignments/submissions/${khalidSubmissionId}/review`), mentorToken)
      .send({ score: 95, status: 'GRADED', certificatePassed: true, feedback: 'تحسّن واضح', expectedVersion: await versionOf(khalidSubmissionId) })
      .expect(200);
    const detail = unwrap<{ history: Array<{ type: string; actor: { name: string | null } }>; certificate: { status: { status: string } } | null }>(
      (await auth(http().get(`/api/assignments/submissions/${khalidSubmissionId}`), mentorToken).expect(200)).body,
    );
    const types = detail.history.map((h) => h.type).reverse();
    expect(types[0]).toBe('SUBMITTED');
    expect(types).toContain('REVIEW_UPDATED');
    expect(types).toContain('REOPENED');
    expect(types).toContain('RESUBMITTED');
    expect(types.at(-1)).toBe('REVIEWED');
    expect(detail.history[0]!.actor.name).toBe('مرشدة التصميم');
    expect(detail.certificate?.status.status).toBeTruthy();
  });

  it('١٢) الشهادة الصادرة لا تُمسّ: المرشد ممنوع، والأدمن بإقرار صريح', async () => {
    await prisma.certificate.create({
      data: {
        studentId: khalidId,
        courseId: designCourseId,
        enrollmentId: khalidEnrollmentId,
        certificateNumber: `ETRA-${randomUUID()}`,
        verificationCode: randomUUID(),
        documentSnapshot: { studentName: 'KHLID', courseTitle: 'معسكر التصميم الجرافيكي' },
      },
    });
    const version = await versionOf(khalidSubmissionId);
    const mentorTry = await auth(http().post(`/api/assignments/submissions/${khalidSubmissionId}/reopen`), mentorToken)
      .send({ reason: 'محاولة بعد الشهادة', expectedVersion: version })
      .expect(409);
    expect(JSON.stringify(mentorTry.body)).toContain('CERTIFICATE_ISSUED_ADMIN_ONLY');
    // تعديل الدرجة وحدها مسموح (القرار باقٍ).
    await auth(http().patch(`/api/assignments/submissions/${khalidSubmissionId}/review`), mentorToken)
      .send({ score: 96, status: 'GRADED', certificatePassed: true, reason: 'تصحيح جمع', expectedVersion: version })
      .expect(200);
    const v2 = await versionOf(khalidSubmissionId);
    await auth(http().post(`/api/assignments/submissions/${khalidSubmissionId}/reopen`), adminToken)
      .send({ reason: 'قرار لجنة أكاديمية', expectedVersion: v2 })
      .expect(409);
    await auth(http().post(`/api/assignments/submissions/${khalidSubmissionId}/reopen`), adminToken)
      .send({ reason: 'قرار لجنة أكاديمية', expectedVersion: v2, acknowledgeIssuedCertificate: true })
      .expect(201);
    const certificate = await prisma.certificate.findFirstOrThrow({ where: { enrollmentId: khalidEnrollmentId } });
    expect(certificate.status).toBe('ISSUED');
    const event = await prisma.assignmentSubmissionEvent.findFirstOrThrow({ where: { submissionId: khalidSubmissionId, reason: 'قرار لجنة أكاديمية' } });
    expect(event.actorRole).toBe('ADMIN');
    expect(event.metadata).toMatchObject({ issuedCertificateAcknowledged: certificate.certificateNumber });
  });

  it('١٣) البحث والتصفية والترقيم من الخادم', async () => {
    const bySara = await list(mentorToken, `tab=ALL&q=${encodeURIComponent('سارة')}`);
    expect(bySara.items.map((i) => i.student.fullName)).toEqual(['سارة']);
    const byCourse = await list(adminToken, `tab=ALL&courseId=${otherCourseId}`);
    expect(byCourse.total).toBe(1);
    const page1 = await list(mentorToken, 'tab=ALL&pageSize=1&page=1');
    const page2 = await list(mentorToken, 'tab=ALL&pageSize=1&page=2');
    expect(page1.totalPages).toBe(2);
    expect(page1.items[0]!.id).not.toBe(page2.items[0]!.id);
    const today = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
    const reviewedToday = await list(mentorToken, `tab=ALL&reviewedFrom=${today}&reviewedTo=${today}`);
    expect(reviewedToday.total).toBe(2);
    await auth(http().get('/api/assignments/submissions/review?pageSize=500'), mentorToken).expect(400);
    const filters = unwrap<{ courses: Array<{ id: string }> }>(
      (await auth(http().get('/api/assignments/submissions/review/filters'), mentorToken).expect(200)).body,
    );
    expect(filters.courses.map((c) => c.id)).toEqual([designCourseId]);
  });

  it('١٤) السجلّ لا يُعدَّل ولا يُحذف على مستوى القاعدة', async () => {
    const event = await prisma.assignmentSubmissionEvent.findFirstOrThrow({ where: { submissionId: khalidSubmissionId } });
    await expect(
      prisma.assignmentSubmissionEvent.update({ where: { id: event.id }, data: { reason: 'تلاعب' } }),
    ).rejects.toThrow();
    await expect(prisma.assignmentSubmissionEvent.delete({ where: { id: event.id } })).rejects.toThrow();
  });

  it('١٥) تسليمٌ قُيّم قبل التحديث (بلا سجلّ) يظهر ويُعدَّل ويُعاد فتحه', async () => {
    const legacyStudent = await prisma.user.create({
      data: { email: 'legacy@review.test', passwordHash: 'x', fullName: 'طالب قديم', role: 'STUDENT' },
    });
    await prisma.enrollment.create({ data: { studentId: legacyStudent.id, courseId: designCourseId, mentorId } });
    const legacy = await prisma.assignmentSubmission.create({
      data: {
        assignmentId: projectId,
        studentId: legacyStudent.id,
        content: 'تسليم قديم',
        status: 'GRADED',
        score: 70,
        certificatePassed: true,
        reviewedById: mentorId,
        submittedAt: new Date('2026-11-01T10:00:00Z'),
        reviewedAt: new Date('2026-11-02T10:00:00Z'),
      },
    });
    const graded = await list(mentorToken, 'tab=GRADED');
    expect(graded.items.find((i) => i.id === legacy.id)).toMatchObject({ version: 0, attempt: 1, score: 70 });
    await auth(http().patch(`/api/assignments/submissions/${legacy.id}/review`), mentorToken)
      .send({ score: 75, status: 'GRADED', certificatePassed: true, reason: 'مراجعة بعد التحديث', expectedVersion: 0 })
      .expect(200);
    await auth(http().post(`/api/assignments/submissions/${legacy.id}/reopen`), mentorToken)
      .send({ reason: 'يحتاج نسخة نهائية', expectedVersion: 1 })
      .expect(201);
    expect(await prisma.assignmentSubmissionEvent.count({ where: { submissionId: legacy.id } })).toBe(2);
  });

  it('١٦) عدّاد لوحة المرشد يطابق تبويب «بانتظار التقييم»', async () => {
    const dashboard = unwrap<{ pendingSubmissions: number }>(
      (await auth(http().get('/api/users/mentor/dashboard'), mentorToken).expect(200)).body,
    );
    const pending = await list(mentorToken, 'tab=PENDING');
    expect(dashboard.pendingSubmissions).toBe(pending.counts.PENDING);
  });
});
