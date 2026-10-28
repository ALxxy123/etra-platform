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
import { GuidanceRiskScheduler } from '../src/modules/guidance/risk/risk.scheduler';

/**
 * اكتشاف التعثّر والتدخّل على قاعدة وتطبيق حقيقيين (§33).
 *
 * ما لا تثبته الوحدة: أن الوقائع تُقرأ من جداول الرحلة كما هي، وأن الحدث نفسه لا يولّد
 * تنبيهين مهما أُعيد الفحص أو تزامن، وأن الإغلاق موثّق ولمالك الإجراء وحده، وأن الطالب
 * لا يرى من ذلك إلا خطوة مساعدة — ولا شيء منه يعمل والمفتاح مطفأ.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type Student = { token: string; id: string; enrollmentId: string };
type Flag = {
  id: string;
  enrollmentId: string;
  type: string;
  severity: string;
  status: string;
  reason: string;
  evidence: { label: string; value: string }[];
  followUpDue: boolean;
  followUpNote: string | null;
  intervention: string | null;
  resolutionNote: string | null;
  student: { fullName: string };
  mentor: { fullName: string } | null;
  resolvedBy: { fullName: string } | null;
};

describeE2E('اكتشاف التعثّر والتدخّل (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let scheduler: GuidanceRiskScheduler;
  let admin = '';
  let adminId = '';
  let trackId = '';
  let versionId = '';
  let milestoneId = '';
  let criteria: string[] = [];
  let packageId = '';
  let mentor = { token: '', id: '', guidanceId: '' };
  let other = { token: '', id: '' };
  let nextHour = 60;

  const evidence = [{ type: 'GIT_COMMIT', url: 'https://github.com/student/work', commitSha: 'a1b2c3d4e5f6' }];
  const NOTE = 'اتصلت بالطالب واتفقنا على مهمة أصغر هذا الأسبوع ثم نراجع الخطة.';
  const later = (days: number) => new Date(Date.now() + days * DAY);
  const day = (at: Date) => new Date(at.getTime() + 3 * HOUR).toISOString().slice(0, 10);

  async function assignedStudent(name: string): Promise<Student> {
    const account = await seededAccount(app, prisma, `${name}@gr.test`, 'STUDENT', `طالب ${name}`);
    const e = await paidEnrollment(http, prisma, account.token, packageId, trackId);
    await auth(http().post(`/api/guidance/admin/enrollments/${e.enrollmentId}/assign`), admin)
      .send({ mentorId: mentor.guidanceId, replaceMentorId: null, reason: 'مؤهَّل للمسار وسعته تسمح', requirements: MENTOR_REQUIREMENTS })
      .expect(200);
    return { ...account, ...e };
  }

  /** جلسة باقة محجوزة ثم منقولة إلى الماضي ليُسجَّل لها نتيجة. */
  async function pastSession(s: Student, agenda: string): Promise<string> {
    const start = new Date(Date.now() + nextHour++ * HOUR);
    start.setUTCMinutes(0, 0, 0);
    await auth(http().post('/api/guidance/mentor/slots'), mentor.token)
      .send({ startsAt: [start.toISOString()], minutes: 30, meetingUrl: 'https://meet.test/r' })
      .expect(201);
    const slot = await prisma.guidanceMentorSlot.findFirstOrThrow({ where: { mentorId: mentor.guidanceId, startAt: start } });
    const sessionId = unwrap<{ sessionId: string }>(
      (await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/sessions`), s.token).send({ slotId: slot.id, agenda }).expect(201)).body,
    ).sessionId;
    const past = new Date(Date.now() - HOUR);
    await prisma.guidanceMentorSlot.update({ where: { id: slot.id }, data: { startAt: past, endAt: new Date(past.getTime() + 30 * 60_000) } });
    await prisma.guidanceSession.update({ where: { id: sessionId }, data: { startAt: past, endAt: new Date(past.getTime() + 30 * 60_000) } });
    return sessionId;
  }

  /** من الدفع إلى خطة معتمدة عبر الـAPI وحده. */
  async function activeStudent(name: string): Promise<Student> {
    const s = await assignedStudent(name);
    const sessionId = await pastSession(s, 'جلسة التشخيص لمراجعة التقرير');
    await auth(http().post(`/api/guidance/mentor/sessions/${sessionId}/outcome`), mentor.token)
      .send({ outcome: 'COMPLETED', summary: 'راجعنا التقرير وحدّدنا التحدي الأساسي', nextSteps: 'سلّم التحدي الأساسي' })
      .expect(200);
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/baseline`), s.token).send({ evidence }).expect(201);
    const baseline = await prisma.guidanceSubmission.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId, kind: 'BASELINE' } });
    await auth(http().post(`/api/guidance/mentor/submissions/${baseline.id}/baseline-review`), mentor.token)
      .send({ startLevelKey: 'L1', scores: criteria.map((criterionId) => ({ criterionId, level: 3 })), feedback: 'بداية جيدة في بناء الواجهة، والاختبارات تحتاج عملاً' })
      .expect(200);
    const planId = unwrap<{ planId: string }>(
      (await auth(http().post(`/api/guidance/mentor/enrollments/${s.enrollmentId}/plans`), mentor.token).send({}).expect(201)).body,
    ).planId;
    await auth(http().put(`/api/guidance/mentor/plans/${planId}`), mentor.token)
      .send({ expectedRevision: 0, items: [{ milestoneId, targetWeek: 1 }], summary: 'نبني الأساس بمخرج قابل للتقييم ثم المشروع النهائي' })
      .expect(200);
    await auth(http().post(`/api/guidance/mentor/plans/${planId}/propose`), mentor.token).send({ expectedRevision: 1 }).expect(200);
    await auth(http().post(`/api/guidance/plans/${planId}/approve`), s.token).send({ expectedRevision: 2 }).expect(200);
    return s;
  }

  const flags = (s: Student) => prisma.guidanceRiskFlag.findMany({ where: { enrollmentId: s.enrollmentId }, orderBy: { createdAt: 'asc' } });
  const mentorList = async (token = mentor.token) => unwrap<Flag[]>((await auth(http().get('/api/guidance/mentor/risk-flags'), token).expect(200)).body);
  const resolve = (id: string, token: string, body: object = { intervention: 'SIMPLER_TASK', note: NOTE }) =>
    auth(http().post(`/api/guidance/mentor/risk-flags/${id}/resolve`), token).send(body);
  const followUp = (id: string, token: string, body: object) => auth(http().post(`/api/guidance/mentor/risk-flags/${id}/follow-up`), token).send(body);
  const notices = (userId: string, title: string, flagId: string) =>
    prisma.notification.count({ where: { userId, title, data: { path: ['riskFlagId'], equals: flagId } } });
  const start = (s: Student) => auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/milestones/${milestoneId}/start`), s.token);
  /** تسليم المرحلة ثم طلب تعديله من المرشد. */
  async function failedAttempt(s: Student) {
    const submissionId = unwrap<{ submissionId: string }>(
      (await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/milestones/${milestoneId}/submissions`), s.token).send({ evidence }).expect(201)).body,
    ).submissionId;
    await auth(http().post(`/api/guidance/mentor/submissions/${submissionId}/review`), mentor.token)
      .send({
        decision: 'CHANGES_REQUESTED',
        scores: criteria.map((criterionId) => ({ criterionId, level: 1 })),
        feedback: 'المعيار الأول غير مستوفى: أضف اختبارات المسار السعيد ثم أعد التسليم',
      })
      .expect(200);
  }

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    stubStreamPay('sp_gr');
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    scheduler = app.get(GuidanceRiskScheduler);
    const codes = await captureOtpCodes(app);
    const adminAccount = await accountAs(http, prisma, codes, 'ADMIN', 'gr-admin@ops.test');
    admin = adminAccount.token;
    adminId = adminAccount.id;
    await setGuidanceEnabled(http, admin, true);
    ({ trackId, versionId } = await publishTrack(http, admin, 'gr-backend', ['gr-http', 'gr-sql']));
    milestoneId = (await prisma.guidanceMilestone.findFirstOrThrow({ where: { versionId } })).id;
    criteria = (await prisma.guidanceRubricCriterion.findMany({ where: { rubric: { versionId } }, orderBy: { position: 'asc' } })).map((c) => c.id);
    packageId = await publishPackage(http, admin, 'gr-pro', 'PRO', 4);
    const m = await seededAccount(app, prisma, 'gr-mentor@ops.test', 'MENTOR', 'سارة مرشدة المتابعة');
    const res = await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({ userId: m.id, families: ['PROGRAMMING'], trackIds: [trackId], maxActive: 30, eligibility: verifiedMentorEligibility([trackId]) })
      .expect(201);
    mentor = { ...m, guidanceId: unwrap<{ id: string }>(res.body).id };
    other = await seededAccount(app, prisma, 'gr-other@ops.test', 'MENTOR', 'مرشد آخر');
  }, 300_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  it('غياب النشاط: تنبيه واحد للحدث مهما أُعيد الفحص، ترتفع درجته في مكانه، ويُغلق موثّقاً لمالكه وحده', async () => {
    const s = await activeStudent('idle');
    // خطة اعتُمدت اليوم والخطوة على الطالب: لا شيء قبل مرور أسبوع.
    await scheduler.run(later(6));
    expect(await flags(s)).toHaveLength(0);

    await scheduler.run(later(8));
    let rows = await flags(s);
    expect(rows).toHaveLength(1);
    const flagId = rows[0]!.id;
    expect(rows[0]).toMatchObject({ type: 'INACTIVITY', severity: 'ATTENTION', status: 'OPEN', reason: 'لا نشاط من الطالب منذ ٨ أيام' });
    expect(await notices(mentor.id, 'طالبك يحتاج متابعة', flagId)).toBe(1);
    expect(await notices(adminId, 'طالب إرشاد يحتاج تدخّلاً', flagId)).toBe(0);
    // الطالب تصله خطوة مساعدة — بلا تسمية ولا درجة ولا رابط للتنبيه.
    const nudges = await prisma.notification.findMany({ where: { userId: s.id, title: 'خطوتك التالية بانتظارك' } });
    expect(nudges).toHaveLength(1);
    expect(JSON.stringify(nudges[0])).not.toMatch(/riskFlagId|تعثّر|انتباه|تدخّل/);

    // الفحص نفسه، وفحصان متزامنان في الأسبوع نفسه: التنبيه نفسه.
    await scheduler.run(later(8));
    await Promise.all([scheduler.run(later(10)), scheduler.run(later(10))]);
    rows = await flags(s);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: flagId, severity: 'ATTENTION', reason: 'لا نشاط من الطالب منذ ١٠ أيام' });
    expect(await notices(mentor.id, 'طالبك يحتاج متابعة', flagId)).toBe(1);

    // أسبوعان: ترتفع الدرجة في التنبيه نفسه ويُبلَّغ المشرف مرة واحدة.
    await scheduler.run(later(15));
    await scheduler.run(later(15));
    rows = await flags(s);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: flagId, severity: 'HIGH' });
    expect(await notices(adminId, 'طالب إرشاد يحتاج تدخّلاً', flagId)).toBe(1);
    expect(await prisma.notification.count({ where: { userId: s.id, title: 'خطوتك التالية بانتظارك' } })).toBe(1);

    // المرشد مالك الإجراء يراه في قائمته وفي رأس طابوره.
    const mine = await mentorList();
    expect(mine.find((f) => f.id === flagId)).toMatchObject({
      type: 'INACTIVITY',
      severity: 'HIGH',
      student: { fullName: 'طالب idle' },
      mentor: { fullName: 'سارة مرشدة المتابعة' },
      followUpDue: false,
    });
    expect(mine.find((f) => f.id === flagId)!.evidence.map((e) => e.label)).toEqual(['آخر نشاط', 'أيام بلا نشاط']);
    const queue = unwrap<{ tasks: { type: string; page: string; riskFlagId?: string; urgent?: boolean; enrollmentId: string }[]; workload: { openRisks: number } }>(
      (await auth(http().get('/api/guidance/mentor/dashboard'), mentor.token).expect(200)).body,
    );
    expect(queue.tasks.find((t) => t.riskFlagId === flagId)).toMatchObject({ type: 'RISK', page: 'risk', urgent: true, enrollmentId: s.enrollmentId });
    expect(queue.workload.openRisks).toBeGreaterThanOrEqual(1);

    // العزل: مرشد غير معيَّن لا يراه ولا يغلقه، والطالب لا مسار له، وقائمة المشرف للمشرف.
    await auth(http().get('/api/guidance/mentor/risk-flags'), other.token).expect(404);
    await resolve(flagId, other.token).expect(404);
    await followUp(flagId, other.token, { followUpOn: day(later(3)), note: 'أتابع لاحقاً' }).expect(404);
    await auth(http().get('/api/guidance/mentor/risk-flags'), s.token).expect(403);
    await resolve(flagId, s.token).expect(403);
    await auth(http().get('/api/guidance/admin/risk-flags'), mentor.token).expect(403);
    const all = unwrap<Flag[]>((await auth(http().get('/api/guidance/admin/risk-flags'), admin).expect(200)).body);
    expect(all.find((f) => f.id === flagId)).toMatchObject({ mentor: { fullName: 'سارة مرشدة المتابعة' }, status: 'OPEN' });
    // لوحة الطالب لا تحمل شيئاً عن التنبيه.
    const dash = (await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/dashboard`), s.token).expect(200)).body;
    expect(JSON.stringify(dash)).not.toMatch(/risk|تعثّر/i);

    // تأجيل المتابعة: ليوم قادم خلال شهر، بما تمّ.
    await followUp(flagId, mentor.token, { followUpOn: day(new Date()), note: 'أتابع لاحقاً' }).expect(422);
    await followUp(flagId, mentor.token, { followUpOn: day(later(45)), note: 'أتابع لاحقاً' }).expect(422);
    await followUp(flagId, mentor.token, { followUpOn: day(later(2)), note: 'تم' }).expect(400);
    await followUp(flagId, mentor.token, { followUpOn: day(later(2)), note: 'ذكّرته برسالة وأنتظر ردّه' }).expect(200);
    await followUp(flagId, mentor.token, { followUpOn: 'غداً', note: 'أتابع لاحقاً' }).expect(400);
    expect((await flags(s))[0]).toMatchObject({ followUpNote: 'ذكّرته برسالة وأنتظر ردّه', status: 'OPEN' });
    // موعد متابعة حان: يتصدّر القائمة.
    await prisma.guidanceRiskFlag.update({ where: { id: flagId }, data: { followUpAt: new Date(Date.now() - HOUR) } });
    expect((await mentorList())[0]).toMatchObject({ id: flagId, followUpDue: true });

    // الإغلاق: بتوثيق، مرة واحدة.
    await resolve(flagId, mentor.token, { intervention: 'SIMPLER_TASK', note: 'تم' }).expect(400);
    await resolve(flagId, mentor.token, { intervention: 'IGNORE', note: NOTE }).expect(400);
    const race = await Promise.all([resolve(flagId, mentor.token), resolve(flagId, mentor.token)]);
    expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await flags(s))[0]).toMatchObject({ status: 'RESOLVED', intervention: 'SIMPLER_TASK', resolutionNote: NOTE, resolvedById: mentor.id });
    await followUp(flagId, mentor.token, { followUpOn: day(later(2)), note: 'أتابع لاحقاً' }).expect(409);
    expect((await mentorList()).find((f) => f.id === flagId)).toMatchObject({ status: 'RESOLVED', resolvedBy: { fullName: 'سارة مرشدة المتابعة' }, followUpDue: false });

    // الحدث الذي أُغلق تنبيهه لا يولّد تنبيهاً ثانياً؛ أسبوع غياب جديد حدثٌ جديد.
    await scheduler.run(later(16));
    expect(await flags(s)).toHaveLength(1);
    await scheduler.run(later(22));
    rows = await flags(s);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ type: 'INACTIVITY', severity: 'HIGH', status: 'OPEN' });
    // المشرف يغلق أي تنبيه.
    await resolve(rows[1]!.id, admin, { intervention: 'PLAN_ADJUSTMENT', note: NOTE }).expect(200);

    // عودة الطالب للنشاط تبدأ العدّ من جديد.
    await start(s).expect(200);
    await scheduler.run(later(6));
    expect(await flags(s)).toHaveLength(2);
  });

  it('الوقائع من جداول الرحلة: تسليم سريع طُلب تعديله، ثلاث محاولات، غياب جلستين، ومشروع تأخّر', async () => {
    const s = await activeStudent('signals');
    await start(s).expect(200);
    await failedAttempt(s);
    await scheduler.run(new Date());
    let rows = await flags(s);
    expect(rows.map((f) => [f.type, f.severity])).toEqual([['RUSHED_WEAK_EVIDENCE', 'ATTENTION']]);
    expect(await prisma.notification.count({ where: { userId: s.id, title: 'خذ وقتك في هذه المرحلة' } })).toBe(1);

    // المحاولة الثالثة تستنفد المحاولات: تدخّل، والمشرف يُبلَّغ. التسليم السريع يبقى تنبيهه القائم.
    await failedAttempt(s);
    await scheduler.run(new Date());
    expect(await flags(s)).toHaveLength(1);
    await failedAttempt(s);
    await scheduler.run(new Date());
    await scheduler.run(new Date());
    rows = await flags(s);
    expect(rows.map((f) => [f.type, f.severity, f.status])).toEqual([
      ['RUSHED_WEAK_EVIDENCE', 'ATTENTION', 'OPEN'],
      ['FAILED_ATTEMPTS', 'HIGH', 'OPEN'],
    ]);
    const failed = rows[1]!;
    expect(failed.reason).toContain('٣ محاولات غير ناجحة');
    expect(await notices(adminId, 'طالب إرشاد يحتاج تدخّلاً', failed.id)).toBe(1);
    expect(await notices(mentor.id, 'طالبك يحتاج متابعة', failed.id)).toBe(1);
    // استنفاد المحاولات ليس غياباً: بعد أسبوعين لا تنبيه غياب، فالخطوة عند المرشد.
    await scheduler.run(later(15));
    expect((await flags(s)).some((f) => f.type === 'INACTIVITY')).toBe(false);

    // غياب جلستين.
    const absent = await activeStudent('absent');
    for (const agenda of ['متابعة المرحلة الأولى مع المرشد', 'متابعة ثانية للمرحلة الأولى']) {
      const sessionId = await pastSession(absent, agenda);
      await auth(http().post(`/api/guidance/mentor/sessions/${sessionId}/outcome`), mentor.token).send({ outcome: 'STUDENT_NO_SHOW' }).expect(200);
      await scheduler.run(new Date());
    }
    const missed = await flags(absent);
    expect(missed.map((f) => [f.type, f.severity, f.reason])).toEqual([['MISSED_SESSIONS', 'ATTENTION', 'غاب الطالب عن جلستين']]);
    expect(await prisma.notification.count({ where: { userId: absent.id, title: 'لنجد موعداً يناسبك' } })).toBe(1);

    // مشروع مرّ موعده والخطوة على الطالب.
    const builder = await activeStudent('builder');
    const rubric = await prisma.guidanceRubric.findFirstOrThrow({ where: { versionId } });
    await prisma.guidanceProject.create({
      data: {
        enrollmentId: builder.enrollmentId,
        title: 'خدمة حجز عيادة',
        brief: 'خدمة حجز تمنع التداخل وتوثّق قراراتها',
        deliverables: 'مستودع واختبارات وملف قرارات',
        rubricId: rubric.id,
        evidenceTypes: ['GIT_COMMIT'],
        status: 'BUILDING',
        dueAt: new Date(Date.now() - 2 * DAY - HOUR),
        assignedById: mentor.id,
      },
    });
    await scheduler.run(new Date());
    expect((await flags(builder)).map((f) => [f.type, f.severity, f.reason])).toEqual([['PROJECT_LATE', 'ATTENTION', 'تأخّر تسليم المشروع النهائي يومين عن موعده']]);
  });

  it('لوحة الإدارة: السعة وما ينتظر والتعثّر وما قُدّم مما في القاعدة، وتكلفة الجلسات بأساسها المعلن', async () => {
    type Overview = {
      windowDays: number;
      enrollments: { status: string; count: number }[];
      attention: { awaitingMatch: number; openAppeals: number; pendingReviews: number; oldestReviewHours: number | null };
      capacity: {
        tracks: { id: string; capacity: number | null; used: number; waiting: number; seats: string }[];
        mentors: { fullName: string; load: number; maxActive: number; state: string; pendingReviews: number; openQuestions: number; openRisks: number }[];
        mentorLoad: number;
        mentorMax: number;
      };
      risk: { open: number; high: number; followUpDue: number; byType: { type: string; count: number }[] };
      sla: { waiting: number; near: number; overdue: number; answered: number; withinSlaPercent: number | null };
      service: { sessions: { completed: number; minutes: number; studentNoShows: number; mentorNoShows: number }; reviews: number; replies: number; certificates: number; sales: { count: number; revenue: number } };
      cost: { sessionHourRate: number | null; sessions: number | null };
    };
    const view = async () => unwrap<Overview>((await auth(http().get('/api/guidance/admin/overview'), admin).expect(200)).body);
    const live = { status: { in: ['PENDING_MATCH', 'DIAGNOSIS', 'ACTIVE', 'PAUSED'] as const } };

    // تسليم ينتظر المراجعة وطالب بلا مرشد: يظهران فيما ينتظر قراراً.
    const pending = await activeStudent('pending');
    await start(pending).expect(200);
    await auth(http().post(`/api/guidance/enrollments/${pending.enrollmentId}/milestones/${milestoneId}/submissions`), pending.token).send({ evidence }).expect(201);
    const unmatched = await seededAccount(app, prisma, 'unmatched@gr.test', 'STUDENT', 'طالب بلا مرشد');
    await paidEnrollment(http, prisma, unmatched.token, packageId, trackId);

    const o = await view();
    const liveCount = await prisma.guidanceEnrollment.count({ where: live });
    const assigned = await prisma.guidanceMentorAssignment.count({ where: { mentorId: mentor.guidanceId, status: 'ACTIVE', enrollment: live } });
    const openFlags = await prisma.guidanceRiskFlag.findMany({ where: { status: 'OPEN' } });
    const completed = await prisma.guidanceSession.count({ where: { status: 'COMPLETED' } });
    const paid = await prisma.guidanceEnrollment.count({ where: { paidAt: { not: null } } });

    expect(o.windowDays).toBe(30);
    expect(o.enrollments.reduce((sum, e) => sum + e.count, 0)).toBe(paid);
    expect(o.attention).toMatchObject({ awaitingMatch: 1, openAppeals: 0, pendingReviews: 1, oldestReviewHours: 0 });
    expect(o.capacity.tracks.find((t) => t.id === trackId)).toMatchObject({ capacity: null, used: liveCount, waiting: 0, seats: 'UNLIMITED' });
    expect(o.capacity.mentors).toHaveLength(1);
    expect(o.capacity.mentors[0]).toMatchObject({
      fullName: 'سارة مرشدة المتابعة',
      load: assigned,
      maxActive: 30,
      state: 'FREE',
      pendingReviews: 1,
      openQuestions: 0,
      openRisks: openFlags.length,
    });
    expect(o.capacity).toMatchObject({ mentorLoad: assigned, mentorMax: 30 });
    expect(assigned).toBe(liveCount - 1);
    expect(o.risk.open).toBe(openFlags.length);
    expect(o.risk.high).toBe(openFlags.filter((f) => f.severity === 'HIGH').length);
    expect(o.risk.byType.reduce((sum, t) => sum + t.count, 0)).toBe(openFlags.length);
    expect(o.risk.open).toBeGreaterThanOrEqual(3);
    // بلا أسئلة أُجيبت في النافذة: الالتزام بالمهلة غير مقاس، لا ١٠٠٪.
    expect(o.sla).toEqual({ waiting: 0, near: 0, overdue: 0, answered: 0, withinSlaPercent: null });
    expect(o.service.sessions).toEqual({ completed, minutes: completed * 30, studentNoShows: 2, mentorNoShows: 0 });
    expect(o.service.reviews).toBe(await prisma.guidanceReview.count());
    expect(o.service.sales).toEqual({ count: paid, revenue: paid * 349 });
    expect(o.service.certificates).toBe(0);
    // بلا تكلفة ساعة محدّدة لا تقدير؛ وبتحديدها يُحسب من دقائق الجلسات المنفَّذة.
    expect(o.cost).toEqual({ sessionHourRate: null, sessions: null });
    await auth(http().patch('/api/settings/admin'), admin).send({ 'guidance.cost.sessionHourRate': -5 }).expect(400);
    await auth(http().patch('/api/settings/admin'), admin).send({ 'guidance.cost.sessionHourRate': 120 }).expect(200);
    expect((await view()).cost).toEqual({ sessionHourRate: 120, sessions: completed * 60 });

    // مقاعد المسار المحدودة، وسعة مرشد بلغت حدّها.
    await auth(http().put(`/api/guidance/admin/tracks/${trackId}/capacity`), admin).send({ capacity: liveCount }).expect(200);
    await prisma.guidanceMentor.update({ where: { id: mentor.guidanceId }, data: { maxActive: assigned } });
    const full = await view();
    expect(full.capacity.tracks.find((t) => t.id === trackId)).toMatchObject({ capacity: liveCount, seats: 'FULL' });
    expect(full.capacity.mentors[0]).toMatchObject({ state: 'FULL' });
    await auth(http().put(`/api/guidance/admin/tracks/${trackId}/capacity`), admin).send({ capacity: null }).expect(200);
    await prisma.guidanceMentor.update({ where: { id: mentor.guidanceId }, data: { maxActive: 30 } });

    await auth(http().get('/api/guidance/admin/overview'), mentor.token).expect(403);

    // «افحص الآن»: الفحص نفسه بطلب المشرف — لا يفتح تنبيهاً لحدث قائم أو مغلق.
    await auth(http().post('/api/guidance/admin/risk-flags/scan'), mentor.token).expect(403);
    const before = await prisma.guidanceRiskFlag.count();
    const scan = unwrap<{ scanned: number; opened: number; escalated: number }>((await auth(http().post('/api/guidance/admin/risk-flags/scan'), admin).expect(200)).body);
    expect(scan).toEqual({ scanned: await prisma.guidanceEnrollment.count({ where: { status: 'ACTIVE' } }), opened: 0, escalated: 0 });
    expect(await prisma.guidanceRiskFlag.count()).toBe(before);
    await auth(http().get('/api/guidance/admin/overview'), pending.token).expect(403);
  });

  it('الحدود: الأيام المستثناة لا تُحسب، وغير النشط خارج الفحص، والمفتاح المطفأ يوقف المسارات والمهمة', async () => {
    const s = await activeStudent('bounds');
    // ثلاثة أيام مستثناة من ثمانية: خمسة أيام غياب لا تنبيه فيها.
    const excluded = [3, 4, 5].map((d) => day(later(d))).join(', ');
    await auth(http().patch('/api/settings/admin'), admin).send({ 'guidance.risk.excludedDays': '2026/10/01' }).expect(400);
    await auth(http().patch('/api/settings/admin'), admin).send({ 'guidance.risk.excludedDays': excluded }).expect(200);
    await scheduler.run(later(8));
    expect(await flags(s)).toHaveLength(0);
    await auth(http().patch('/api/settings/admin'), admin).send({ 'guidance.risk.excludedDays': '' }).expect(200);

    // اشتراك انتهت مدته أو توقّف: خارج الفحص.
    const ended = await activeStudent('ended');
    await prisma.guidanceEnrollment.update({ where: { id: ended.enrollmentId }, data: { endsAt: later(5) } });
    const paused = await activeStudent('paused');
    await prisma.guidanceEnrollment.update({ where: { id: paused.enrollmentId }, data: { status: 'PAUSED' } });
    await scheduler.run(later(8));
    expect(await flags(ended)).toHaveLength(0);
    expect(await flags(paused)).toHaveLength(0);
    const [flag] = await flags(s);
    expect(flag).toMatchObject({ type: 'INACTIVITY', status: 'OPEN' });

    await setGuidanceEnabled(http, admin, false);
    try {
      await auth(http().get('/api/guidance/mentor/risk-flags'), mentor.token).expect(404);
      await auth(http().get('/api/guidance/admin/risk-flags'), admin).expect(404);
      await auth(http().get('/api/guidance/admin/overview'), admin).expect(404);
      await auth(http().post('/api/guidance/admin/risk-flags/scan'), admin).expect(404);
      await resolve(flag!.id, mentor.token).expect(404);
      const before = await prisma.guidanceRiskFlag.count();
      // اشتراك عاد نشطاً وله مشروع مرّ موعده: إشارة قائمة الآن، والمهمة لا تمسّها والمفتاح مطفأ.
      await prisma.guidanceEnrollment.update({ where: { id: paused.enrollmentId }, data: { status: 'ACTIVE' } });
      const rubric = await prisma.guidanceRubric.findFirstOrThrow({ where: { versionId } });
      await prisma.guidanceProject.create({
        data: {
          enrollmentId: paused.enrollmentId,
          title: 'خدمة حجز عيادة',
          brief: 'خدمة حجز تمنع التداخل وتوثّق قراراتها',
          deliverables: 'مستودع واختبارات وملف قرارات',
          rubricId: rubric.id,
          evidenceTypes: ['GIT_COMMIT'],
          status: 'BUILDING',
          dueAt: new Date(Date.now() - 9 * DAY),
          assignedById: mentor.id,
        },
      });
      await scheduler.tick();
      expect(await prisma.guidanceRiskFlag.count()).toBe(before);
    } finally {
      await setGuidanceEnabled(http, admin, true);
    }
    await scheduler.tick();
    expect((await flags(paused)).map((f) => [f.type, f.severity])).toEqual([['PROJECT_LATE', 'HIGH']]);
  });
});
