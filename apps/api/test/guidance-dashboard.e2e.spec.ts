import { verifiedMentorEligibility, MENTOR_REQUIREMENTS } from './guidance-e2e-helpers';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyTestEnv, captureOtpCodes, createTestApp, hasTestDatabase, resetTestSchema, unwrap } from './e2e-setup';
import {
  accountAs,
  auth,
  paidEnrollment,
  publishPackage,
  publishTrack,
  seededAccount,
  setGuidanceEnabled,
  stubStreamPay,
} from './guidance-e2e-helpers';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { GuidanceExpiryScheduler } from '../src/modules/guidance/expiry/guidance-expiry.scheduler';

/**
 * لوحة الطالب وطابور المرشد ونهاية المدة على قاعدة وتطبيق حقيقيين (§34، AC-13).
 *
 * ما لا تثبته الوحدة: أن «الإجراء التالي» يتبع حالة الرحلة الفعلية خطوة خطوة، وأن طابور
 * المرشد لطلابه المعيَّنين وحدهم، وأن نهاية المدة توقف الخدمات وتلغي الجلسة المحجوزة وتعيد
 * رصيدها مرة واحدة مهما أُعيدت المهمة — ولا تعمل والمفتاح مطفأ.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type Student = { token: string; id: string; enrollmentId: string };
type Next = { kind: string; title: string; page: string; milestoneId?: string };
type StudentDash = {
  status: string;
  mentor: string | null;
  next: Next;
  current: { title: string; status: string } | null;
  progress: { passed: number; total: number };
  session: { id: string; purpose: string } | null;
  feedback: { decision: string; title: string }[];
  duration: { daysLeft: number | null };
  balances: { sessions: { granted: number; available: number } | null };
  skills: { measured: number; total: number };
};
type MentorDash = {
  workload: { students: number; pendingReviews: number; tasks: number; sessionsToday: number };
  tasks: { type: string; page: string; enrollmentId: string; student: { fullName: string }; title: string; waitingHours: number; submissionId?: string }[];
  sessionsToday: { enrollmentId: string }[];
};

describeE2E('لوحة الطالب وطابور المرشد ونهاية المدة (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let expiry: GuidanceExpiryScheduler;
  let admin = '';
  let trackId = '';
  let versionId = '';
  let milestoneId = '';
  let rubricId = '';
  let criterionId = '';
  let packageId = '';
  let mentor = { token: '', id: '', guidanceId: '' };
  let other = { token: '', id: '' };
  let nextHour = 60;

  const evidence = [{ type: 'GIT_COMMIT', url: 'https://github.com/student/work', commitSha: 'a1b2c3d4e5f6' }];
  const FEEDBACK = 'العمل يحقق شروط القبول، والاختبارات تثبت السلوك المطلوب بوضوح';

  async function openSlot(offsetHours = nextHour++) {
    const start = new Date(Date.now() + offsetHours * HOUR);
    start.setUTCMinutes(0, 0, 0);
    await auth(http().post('/api/guidance/mentor/slots'), mentor.token)
      .send({ startsAt: [start.toISOString()], minutes: 30, meetingUrl: 'https://meet.test/d' })
      .expect(201);
    return prisma.guidanceMentorSlot.findFirstOrThrow({ where: { mentorId: mentor.guidanceId, startAt: start } });
  }
  const book = (s: Student, slotId: string) =>
    auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/sessions`), s.token).send({ slotId, agenda: 'جلسة مع المرشد لمراجعة العمل' });

  /** يكمل جلسة محجوزة: الاختبار يعيد موعدها إلى الماضي ليُسجَّل مآلها. */
  async function complete(sessionId: string) {
    const session = await prisma.guidanceSession.findUniqueOrThrow({ where: { id: sessionId } });
    const past = new Date(Date.now() - HOUR);
    const end = new Date(past.getTime() + 30 * 60_000);
    await prisma.guidanceMentorSlot.update({ where: { id: session.slotId }, data: { startAt: past, endAt: end } });
    await prisma.guidanceSession.update({ where: { id: sessionId }, data: { startAt: past, endAt: end } });
    await auth(http().post(`/api/guidance/mentor/sessions/${sessionId}/outcome`), mentor.token)
      .send({ outcome: 'COMPLETED', summary: 'راجعنا العمل وحدّدنا الخطوة التالية', nextSteps: 'أكمل المطلوب' })
      .expect(200);
  }

  async function paidStudent(name: string): Promise<Student> {
    const account = await seededAccount(app, prisma, `${name}@gd.test`, 'STUDENT', `طالب ${name}`);
    return { ...account, ...(await paidEnrollment(http, prisma, account.token, packageId, trackId)) };
  }
  const assign = (s: Student) =>
    auth(http().post(`/api/guidance/admin/enrollments/${s.enrollmentId}/assign`), admin)
      .send({ mentorId: mentor.guidanceId, replaceMentorId: null, reason: 'مؤهَّل للمسار وسعته تسمح', requirements: MENTOR_REQUIREMENTS })
      .expect(200);

  async function approvePlan(s: Student) {
    const planId = unwrap<{ planId: string }>(
      (await auth(http().post(`/api/guidance/mentor/enrollments/${s.enrollmentId}/plans`), mentor.token).send({}).expect(201)).body,
    ).planId;
    await auth(http().put(`/api/guidance/mentor/plans/${planId}`), mentor.token)
      .send({ expectedRevision: 0, items: [{ milestoneId, targetWeek: 1 }], summary: 'نبني الأساس بمخرج قابل للتقييم ثم المشروع النهائي' })
      .expect(200);
    await auth(http().post(`/api/guidance/mentor/plans/${planId}/propose`), mentor.token).send({ expectedRevision: 1 }).expect(200);
    return planId;
  }

  /** من الدفع إلى خطة معتمدة — للاختبارات التي تبدأ من اشتراك نشط. */
  async function activeStudent(name: string): Promise<Student> {
    const s = await paidStudent(name);
    await assign(s);
    const sessionId = unwrap<{ sessionId: string }>((await book(s, (await openSlot()).id).expect(201)).body).sessionId;
    await complete(sessionId);
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/baseline`), s.token).send({ evidence }).expect(201);
    const baseline = await prisma.guidanceSubmission.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId, kind: 'BASELINE' } });
    await auth(http().post(`/api/guidance/mentor/submissions/${baseline.id}/baseline-review`), mentor.token)
      .send({ startLevelKey: 'L1', scores: [{ criterionId, level: 3 }], feedback: FEEDBACK })
      .expect(200);
    const planId = await approvePlan(s);
    await auth(http().post(`/api/guidance/plans/${planId}/approve`), s.token).send({ expectedRevision: 2 }).expect(200);
    return s;
  }

  const dash = async (s: Student, token = s.token) =>
    unwrap<StudentDash>((await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/dashboard`), token).expect(200)).body);
  const queue = async (token = mentor.token) => unwrap<MentorDash>((await auth(http().get('/api/guidance/mentor/dashboard'), token).expect(200)).body);
  const tasksOf = async (s: Student) => (await queue()).tasks.filter((t) => t.enrollmentId === s.enrollmentId).map((t) => t.type);

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    stubStreamPay('sp_gd');
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    expiry = app.get(GuidanceExpiryScheduler);
    const codes = await captureOtpCodes(app);
    admin = (await accountAs(http, prisma, codes, 'ADMIN', 'gd-admin@ops.test')).token;
    await setGuidanceEnabled(http, admin, true);
    ({ trackId, versionId } = await publishTrack(http, admin, 'gd-backend', ['gd-http', 'gd-sql']));
    milestoneId = (await prisma.guidanceMilestone.findFirstOrThrow({ where: { versionId } })).id;
    const rubric = await prisma.guidanceRubric.findFirstOrThrow({ where: { versionId }, include: { criteria: true } });
    rubricId = rubric.id;
    criterionId = rubric.criteria[0]!.id;
    packageId = await publishPackage(http, admin, 'gd-pro', 'PRO', 4, 349, [{ key: 'project.resubmission_cycles', value: 2 }]);
    const m = await seededAccount(app, prisma, 'gd-mentor@ops.test', 'MENTOR', 'خالد مرشد اللوحة');
    const res = await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({ userId: m.id, families: ['PROGRAMMING'], trackIds: [trackId], maxActive: 30, eligibility: verifiedMentorEligibility([trackId]) })
      .expect(201);
    mentor = { ...m, guidanceId: unwrap<{ id: string }>(res.body).id };
    other = await seededAccount(app, prisma, 'gd-other@ops.test', 'MENTOR', 'مرشد آخر');
  }, 300_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  it('«الإجراء التالي» يتبع الرحلة خطوة خطوة، وطابور المرشد يتبعه — لطلابه وحدهم', async () => {
    const s = await paidStudent('journey');
    let d = await dash(s);
    expect(d).toMatchObject({ status: 'PENDING_MATCH', mentor: null, next: { kind: 'WAIT', title: 'بانتظار تعيين مرشدك' } });
    expect(d.duration.daysLeft).toBeNull();

    await assign(s);
    d = await dash(s);
    // الطالب يرى الاسم الأول لمرشده فقط.
    expect(d).toMatchObject({ mentor: 'خالد', next: { kind: 'ACT', title: 'احجز جلسة التشخيص', page: 'sessions' } });
    expect(await tasksOf(s)).toEqual([]);

    const sessionId = unwrap<{ sessionId: string }>((await book(s, (await openSlot()).id).expect(201)).body).sessionId;
    d = await dash(s);
    expect(d.next).toMatchObject({ kind: 'WAIT', title: 'جلسة التشخيص محجوزة' });
    expect(d.session).toMatchObject({ id: sessionId, purpose: 'DIAGNOSIS' });
    expect(d.balances.sessions).toEqual({ granted: 4, available: 3 });

    // مضى موعد الجلسة بلا نتيجة: تظهر في طابور المرشد.
    const session = await prisma.guidanceSession.findUniqueOrThrow({ where: { id: sessionId } });
    const past = new Date(Date.now() - 2 * HOUR);
    await prisma.guidanceMentorSlot.update({ where: { id: session.slotId }, data: { startAt: past, endAt: new Date(past.getTime() + 30 * 60_000) } });
    await prisma.guidanceSession.update({ where: { id: sessionId }, data: { startAt: past, endAt: new Date(past.getTime() + 30 * 60_000) } });
    expect(await tasksOf(s)).toEqual(['OUTCOME']);
    await complete(sessionId);
    expect(await tasksOf(s)).toEqual([]);

    expect((await dash(s)).next).toMatchObject({ kind: 'ACT', title: 'سلّم التحدي الأساسي', page: 'plan' });
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/baseline`), s.token).send({ evidence }).expect(201);
    expect((await dash(s)).next).toMatchObject({ kind: 'WAIT', title: 'التحدي الأساسي عند مرشدك' });
    let q = await queue();
    expect(q.tasks.find((t) => t.enrollmentId === s.enrollmentId)).toMatchObject({ type: 'REVIEW', page: 'journey', student: { fullName: 'طالب journey' } });
    expect(q.workload.pendingReviews).toBeGreaterThanOrEqual(1);
    // مرشد غير معيَّن لا يرى شيئاً من هذا، والأدمن لا طابور له.
    await auth(http().get('/api/guidance/mentor/dashboard'), other.token).expect(404);
    await auth(http().get('/api/guidance/mentor/dashboard'), admin).expect(403);

    const baseline = await prisma.guidanceSubmission.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId, kind: 'BASELINE' } });
    await auth(http().post(`/api/guidance/mentor/submissions/${baseline.id}/baseline-review`), mentor.token)
      .send({ startLevelKey: 'L1', scores: [{ criterionId, level: 3 }], feedback: FEEDBACK })
      .expect(200);
    expect(await tasksOf(s)).toEqual(['PLAN']);
    expect((await dash(s)).next).toMatchObject({ kind: 'WAIT', title: 'يعدّ مرشدك خطتك' });

    const planId = await approvePlan(s);
    expect(await tasksOf(s)).toEqual([]);
    expect((await dash(s)).next).toMatchObject({ kind: 'ACT', title: 'راجع خطتك واعتمدها', page: 'plan' });
    await auth(http().post(`/api/guidance/plans/${planId}/approve`), s.token).send({ expectedRevision: 2 }).expect(200);

    d = await dash(s);
    expect(d).toMatchObject({ status: 'ACTIVE', next: { kind: 'ACT', title: 'ابدأ «المرحلة الأولى»', page: 'milestone', milestoneId }, progress: { passed: 0, total: 1 } });
    const activeEnrollment = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: s.enrollmentId } });
    expect(d.duration.daysLeft).toBe(Math.ceil((activeEnrollment.endsAt!.getTime() - Date.now()) / 86_400_000));
    const base = `/api/guidance/enrollments/${s.enrollmentId}/milestones/${milestoneId}`;
    await auth(http().post(`${base}/start`), s.token).expect(200);
    expect((await dash(s)).next.title).toBe('أكمل «المرحلة الأولى» وسلّمها');
    const submissionId = unwrap<{ submissionId: string }>((await auth(http().post(`${base}/submissions`), s.token).send({ evidence }).expect(201)).body).submissionId;
    expect((await dash(s)).next).toMatchObject({ kind: 'WAIT', page: 'milestones' });
    q = await queue();
    expect(q.tasks.find((t) => t.enrollmentId === s.enrollmentId)).toMatchObject({ type: 'REVIEW', page: 'review', submissionId, waitingHours: 0 });

    await auth(http().post(`/api/guidance/mentor/submissions/${submissionId}/review`), mentor.token)
      .send({ decision: 'PASSED', scores: [{ criterionId, level: 4 }], feedback: FEEDBACK })
      .expect(200);
    d = await dash(s);
    expect(d).toMatchObject({ progress: { passed: 1, total: 1 }, current: null, skills: { measured: 2, total: 2 } });
    expect(d.next).toMatchObject({ kind: 'WAIT', title: 'يسند مرشدك مشروعك النهائي', page: 'project' });
    expect(d.feedback[0]).toMatchObject({ decision: 'PASSED', title: 'المرحلة الأولى' });
    expect(await tasksOf(s)).toEqual(['ASSIGN_PROJECT']);

    await auth(http().put(`/api/guidance/mentor/enrollments/${s.enrollmentId}/project`), mentor.token)
      .send({
        title: 'نظام حجز مواعيد عيادة',
        brief: 'عيادة صغيرة تحتاج حجز مواعيد بلا تعارض، مع إلغاء وإعادة جدولة وسجل للتغييرات.',
        deliverables: 'مستودع بالكود والاختبارات، وREADME يشرح التشغيل والقرارات.',
        rubricId,
        evidenceTypes: ['GIT_COMMIT'],
      })
      .expect(200);
    expect((await dash(s)).next).toMatchObject({ kind: 'ACT', page: 'project' });
    const projectSubmission = unwrap<{ submissionId: string }>(
      (await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/project/submissions`), s.token).send({ evidence }).expect(201)).body,
    ).submissionId;
    expect((await queue()).tasks.find((t) => t.enrollmentId === s.enrollmentId)).toMatchObject({ type: 'REVIEW', page: 'project' });
    await auth(http().post(`/api/guidance/mentor/project-submissions/${projectSubmission}/review`), mentor.token)
      .send({ decision: 'PASSED', scores: [{ criterionId, level: 3 }], feedback: FEEDBACK })
      .expect(200);
    expect((await dash(s)).next).toMatchObject({ kind: 'WAIT', title: 'ينتظر التقييم الختامي', page: 'report' });
    expect(await tasksOf(s)).toEqual(['FINAL']);

    await auth(http().post(`/api/guidance/mentor/enrollments/${s.enrollmentId}/final-assessment`), mentor.token)
      .send({
        summary: 'بنى خدمة حجز موثوقة باختبارات تثبت منع الحجز المزدوج، ووثّق قراراته.',
        developmentPoints: 'يحتاج تعميق المراقبة وقياس الأداء تحت الحمل.',
        verification: 'سألته عن سبب اختيار القيد الفريد وكيف يختبر التزامن — أجاب بثقة.',
      })
      .expect(201);
    expect((await dash(s)).next).toMatchObject({ kind: 'DONE', title: 'مبروك — شهادتك جاهزة', page: 'report' });
    // المكتمل خرج من طابور المرشد ومن عدد طلابه.
    expect(await tasksOf(s)).toEqual([]);

    const intruder = await seededAccount(app, prisma, 'gd-intruder@gd.test', 'STUDENT');
    await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/dashboard`), intruder.token).expect(404);
    await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/dashboard`), mentor.token).expect(403);
  });

  it('نهاية المدة (AC-13): توقف الخدمات وتلغي الجلسة المحجوزة وتعيد رصيدها — مرة واحدة مهما أُعيدت', async () => {
    const s = await activeStudent('expiry');
    const untouched = await activeStudent('still-active');

    // جلسة متابعة محجوزة قبل النهاية، وموعد بعد النهاية لا يُحجز ولو بقي رصيد.
    const enrollment = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: s.enrollmentId } });
    const afterEnd = await openSlot((enrollment.endsAt!.getTime() - Date.now()) / HOUR + 5);
    await book(s, afterEnd.id).expect(409);
    const sessionId = unwrap<{ sessionId: string }>((await book(s, (await openSlot()).id).expect(201)).body).sessionId;
    expect((await dash(s)).balances.sessions).toEqual({ granted: 4, available: 2 });

    // تذكير قبل النهاية بأسبوع — مرة واحدة.
    await prisma.guidanceEnrollment.update({ where: { id: s.enrollmentId }, data: { endsAt: new Date(Date.now() + 3 * DAY) } });
    expect(await expiry.run(new Date())).toEqual({ expired: 0, reminded: 1 });
    expect(await expiry.run(new Date())).toEqual({ expired: 0, reminded: 0 });
    expect(await prisma.notification.count({ where: { userId: s.id, dedupeKey: { startsWith: `guidance-enrollment:${s.enrollmentId}:ending-soon:` } } })).toBe(1);
    expect((await dash(s)).duration.daysLeft).toBe(3);

    await prisma.guidanceEnrollment.update({ where: { id: s.enrollmentId }, data: { endsAt: new Date(Date.now() - HOUR) } });
    // الخادم يرفض من لحظة النهاية نفسها — قبل أن تعمل المهمة.
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/milestones/${milestoneId}/start`), s.token).expect(404);

    expect((await expiry.run(new Date())).expired).toBe(1);
    expect((await expiry.run(new Date())).expired).toBe(0);
    const after = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: s.enrollmentId } });
    expect(after.status).toBe('EXPIRED');
    expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: untouched.enrollmentId } })).status).toBe('ACTIVE');
    // الجلسة المحجوزة أُلغيت من الفريق وعاد رصيدها — بقيد تحرير واحد.
    expect((await prisma.guidanceSession.findUniqueOrThrow({ where: { id: sessionId } })).status).toBe('CANCELLED_BY_STAFF');
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: s.enrollmentId, type: 'RELEASE' } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: s.id, dedupeKey: { startsWith: `guidance-enrollment:${s.enrollmentId}:expired:` } } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: mentor.id, dedupeKey: { startsWith: `guidance-enrollment:${s.enrollmentId}:expired:` } } })).toBe(1);

    // بعد النهاية: لا حجز ولا بدء، والتقرير واللوحة مقروءان.
    await book(s, (await openSlot()).id).expect(404);
    const d = await dash(s);
    expect(d).toMatchObject({ status: 'EXPIRED', next: { kind: 'DONE', title: 'انتهت مدة باقتك', page: 'report' }, session: null });
    expect(d.duration.daysLeft).toBe(0);
    await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/report`), s.token).expect(200);
    await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/progress`), s.token).expect(200);
  });

  it('المفتاح المطفأ: لا لوحات، والمهمة المجدولة لا تمسّ شيئاً', async () => {
    const s = await activeStudent('switch');
    await prisma.guidanceEnrollment.update({ where: { id: s.enrollmentId }, data: { endsAt: new Date(Date.now() - HOUR) } });
    await setGuidanceEnabled(http, admin, false);
    try {
      await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/dashboard`), s.token).expect(404);
      await auth(http().get('/api/guidance/mentor/dashboard'), mentor.token).expect(404);
      await expiry.tick();
      expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: s.enrollmentId } })).status).toBe('ACTIVE');
    } finally {
      await setGuidanceEnabled(http, admin, true);
    }
    await expiry.tick();
    expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: s.enrollmentId } })).status).toBe('EXPIRED');
  });
});
