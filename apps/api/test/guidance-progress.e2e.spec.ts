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
  seededAccount,
  setGuidanceEnabled,
  stubStreamPay,
} from './guidance-e2e-helpers';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * مراحل الخطة على قاعدة وتطبيق حقيقيين (§17–§19، AC-06/07).
 *
 * ما لا تثبته الوحدة: أن الخادم وحده يفتح المرحلة التالية ويسجّل دليل المهارة،
 * وأن حدّ النجاح والمعيار الحرج يقيّدان المرشد نفسه، وأن المحاولات لا تتجاوز
 * حدّها بطلبات متزامنة، وأن سجلّ الانتقالات للإضافة فقط في القاعدة نفسها.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;
const HOUR = 3_600_000;

type Row = { progressId: string; milestoneId: string; position: number; status: string; attemptsUsed: number; attemptsAllowed: number; title: string };
type Overview = {
  status: string;
  passed: number;
  milestones: Row[];
  skills: { skillId: string; targetLevel: number; level: number | null; evidence: { level: number; submissionId: string }[] }[];
};
type Detail = {
  progress: Row;
  content: { title: string; rubric: { passingScore: number; criteria: { id: string; isCritical: boolean }[] } | null } | null;
  submissions: {
    id: string;
    attempt: number;
    status: string;
    review: { id: string; decision: string; feedback: string; internalNotes?: string; dueAt: string | null; appeal: { id: string; status: string } | null } | null;
  }[];
  actions: { canStart: boolean; canSubmit: boolean; attemptsLeft: number; appealOpen: boolean; canAppeal: boolean };
};

describeE2E('مراحل الخطة: التسليم والمراجعة والاعتراض (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin = '';
  let trackId = '';
  let versionId = '';
  let packageId = '';
  let mentor = { token: '', id: '', guidanceId: '' };
  let other = { token: '', id: '' };
  let nextHour = 60;
  const milestone: Record<string, string> = {};
  let criteria: string[] = [];

  const evidence = [{ type: 'GIT_COMMIT', url: 'https://github.com/student/work', commitSha: 'a1b2c3d4e5f6' }];
  const FEEDBACK = 'المعيار الأول غير مستوفى: أضف اختبارات المسار السعيد ثم أعد التسليم';

  /** مسار بمستويين وثلاث مراحل (الثانية اختيارية) وRubric: حرج ٦٠ + ٤٠، وحدّ النجاح ٧٠. */
  async function publishRichTrack() {
    const skills: string[] = [];
    for (const slug of ['gp-http', 'gp-sql']) {
      const res = await auth(http().post('/api/guidance/admin/skills'), admin).send({ slug, name: `مهارة ${slug}` }).expect(201);
      skills.push(unwrap<{ id: string }>(res.body).id);
    }
    const created = await auth(http().post('/api/guidance/admin/tracks'), admin)
      .send({ slug: 'gp-backend', title: 'مسار المراحل', family: 'PROGRAMMING' })
      .expect(201);
    const body = unwrap<{ track: { id: string }; versionId: string }>(created.body);
    const m = (key: string, levelKey: string, title: string, isRequired: boolean, baseline = false) => ({
      key,
      levelKey,
      title,
      problem: 'مشكلة عملية واضحة للمرحلة',
      expectedOutput: 'مخرج قابل للتقييم',
      acceptanceCriteria: 'شرط قبول واضح',
      estimatedHours: 12,
      evidenceTypes: ['GIT_COMMIT'],
      rubricKey: 'r',
      isRequired,
      skillIds: skills,
      challenges: baseline
        ? [{ key: 'gp-baseline', title: 'التحدي الأساسي', prompt: 'ابنِ واجهة REST صغيرة', evidenceTypes: ['GIT_COMMIT'], rubricKey: 'r', isBaseline: true }]
        : [{ key: `${key}-c`, title: `تحدي ${title}`, prompt: 'نص تحدي المرحلة العملي', evidenceTypes: ['GIT_COMMIT'], rubricKey: 'r', isBaseline: false }],
    });
    await auth(http().put(`/api/guidance/admin/versions/${body.versionId}/content`), admin)
      .send({
        requirements: ['حاسوب شخصي'],
        levels: [
          { key: 'L1', title: 'الأساسيات' },
          { key: 'L2', title: 'المتقدم' },
        ],
        skills: [
          { skillId: skills[0], levelKey: 'L1', targetLevel: 3 },
          { skillId: skills[1], levelKey: 'L2', targetLevel: 4 },
        ],
        rubrics: [
          {
            key: 'r',
            title: 'Rubric',
            passingScore: 70,
            criteria: [
              { title: 'الصحة', weight: 60, isCritical: true },
              { title: 'الوضوح', weight: 40, isCritical: false },
            ],
          },
        ],
        milestones: [m('m1', 'L1', 'الأساس', true, true), m('m2', 'L1', 'إثراء', false), m('m3', 'L2', 'المتقدم', true)],
      })
      .expect(200);
    for (const action of ['SUBMIT', 'APPROVE', 'PUBLISH']) {
      await auth(http().post(`/api/guidance/admin/versions/${body.versionId}/transition`), admin).send({ action }).expect(200);
    }
    trackId = body.track.id;
    versionId = body.versionId;
    await auth(http().put(`/api/guidance/admin/tracks/${trackId}/launch`), admin)
      .send({ launchState: 'OPEN', emergencyDisabled: false, reason: 'مسار اختبار مراحل متاح صراحة بعد نشر المحتوى' }).expect(200);
    for (const row of await prisma.guidanceMilestone.findMany({ where: { versionId } })) milestone[row.key] = row.id;
    criteria = (await prisma.guidanceRubricCriterion.findMany({ where: { rubric: { versionId } }, orderBy: { position: 'asc' } })).map((c) => c.id);
  }

  /** جلسة التشخيص مكتملة عبر الـAPI نفسه. */
  async function completeDiagnosis(token: string, enrollmentId: string) {
    const start = new Date(Date.now() + nextHour++ * HOUR);
    start.setUTCMinutes(0, 0, 0);
    await auth(http().post('/api/guidance/mentor/slots'), mentor.token)
      .send({ startsAt: [start.toISOString()], minutes: 30, meetingUrl: 'https://meet.test/d' })
      .expect(201);
    const slot = await prisma.guidanceMentorSlot.findFirstOrThrow({ where: { mentorId: mentor.guidanceId, startAt: start } });
    const booked = await auth(http().post(`/api/guidance/enrollments/${enrollmentId}/sessions`), token)
      .send({ slotId: slot.id, agenda: 'جلسة التشخيص لمراجعة التقرير' })
      .expect(201);
    const sessionId = unwrap<{ sessionId: string }>(booked.body).sessionId;
    const past = new Date(Date.now() - HOUR);
    await prisma.guidanceMentorSlot.update({ where: { id: slot.id }, data: { startAt: past, endAt: new Date(past.getTime() + 30 * 60_000) } });
    await prisma.guidanceSession.update({ where: { id: sessionId }, data: { startAt: past, endAt: new Date(past.getTime() + 30 * 60_000) } });
    await auth(http().post(`/api/guidance/mentor/sessions/${sessionId}/outcome`), mentor.token)
      .send({ outcome: 'COMPLETED', summary: 'راجعنا التقرير وحدّدنا التحدي الأساسي', nextSteps: 'سلّم التحدي الأساسي' })
      .expect(200);
  }

  /** خطة جديدة (أو إصدار لاحق بسبب) ببنود مرتّبة، معتمدة من الطالب. */
  async function approvePlan(s: { token: string; enrollmentId: string }, ids: string[], reason?: string) {
    const planId = unwrap<{ planId: string }>(
      (await auth(http().post(`/api/guidance/mentor/enrollments/${s.enrollmentId}/plans`), mentor.token).send(reason ? { reason } : {}).expect(201)).body,
    ).planId;
    await auth(http().put(`/api/guidance/mentor/plans/${planId}`), mentor.token)
      .send({
        expectedRevision: 0,
        items: ids.map((id, i) => ({ milestoneId: id, targetWeek: i + 1 })),
        summary: 'نبني الأساس ثم المستوى المتقدم بمخرج قابل للتقييم في كل مرحلة',
      })
      .expect(200);
    await auth(http().post(`/api/guidance/mentor/plans/${planId}/propose`), mentor.token).send({ expectedRevision: 1 }).expect(200);
    await auth(http().post(`/api/guidance/plans/${planId}/approve`), s.token).send({ expectedRevision: 2 }).expect(200);
  }

  /** طالب مدفوع ومعيَّن وخطته معتمدة — من الدفع إلى الخطة عبر الـAPI وحده. */
  async function activeStudent(name: string, keys = ['m1', 'm3']) {
    const account = await seededAccount(app, prisma, `${name}@gp.test`, 'STUDENT', `طالب ${name}`);
    const e = await paidEnrollment(http, prisma, account.token, packageId, trackId);
    const s = { ...account, ...e };
    await auth(http().post(`/api/guidance/admin/enrollments/${s.enrollmentId}/assign`), admin)
      .send({ mentorId: mentor.guidanceId, replaceMentorId: null, reason: 'مؤهَّل للمسار وسعته تسمح', requirements: MENTOR_REQUIREMENTS })
      .expect(200);
    await completeDiagnosis(s.token, s.enrollmentId);
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/baseline`), s.token).send({ evidence }).expect(201);
    const baseline = await prisma.guidanceSubmission.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId, kind: 'BASELINE' } });
    await auth(http().post(`/api/guidance/mentor/submissions/${baseline.id}/baseline-review`), mentor.token)
      .send({
        startLevelKey: 'L1',
        scores: criteria.map((criterionId) => ({ criterionId, level: 3 })),
        feedback: 'بداية جيدة في بناء الواجهة، والاختبارات تحتاج عملاً',
      })
      .expect(200);
    await approvePlan(s, keys.map((k) => milestone[k]!));
    return s;
  }

  const overview = async (token: string, enrollmentId: string) =>
    unwrap<Overview>((await auth(http().get(`/api/guidance/enrollments/${enrollmentId}/progress`), token).expect(200)).body);
  const detail = async (token: string, enrollmentId: string, key: string) =>
    unwrap<Detail>((await auth(http().get(`/api/guidance/enrollments/${enrollmentId}/milestones/${milestone[key]}`), token).expect(200)).body);
  const start = (s: { token: string; enrollmentId: string }, key: string, token = s.token) =>
    auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/milestones/${milestone[key]}/start`), token);
  const submit = (s: { token: string; enrollmentId: string }, key: string, body: unknown = { evidence }, token = s.token) =>
    auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/milestones/${milestone[key]}/submissions`), token).send(body as object);
  const submitted = async (s: { token: string; enrollmentId: string }, key: string) =>
    unwrap<{ submissionId: string }>((await submit(s, key).expect(201)).body).submissionId;

  /** مراجعة بمستويَي المعيارين [الحرج، غير الحرج]: ‎[3,3]=٧٥٪، ‎[2,2]=٥٠٪، ‎[1,4]=٥٥٪ والحرج ساقط. */
  const review = (submissionId: string, decision: 'PASSED' | 'CHANGES_REQUESTED', levels: [number, number], token = mentor.token, extra: object = {}) =>
    auth(http().post(`/api/guidance/mentor/submissions/${submissionId}/review`), token).send({
      decision,
      scores: criteria.map((criterionId, i) => ({ criterionId, level: levels[i] })),
      feedback: FEEDBACK,
      ...extra,
    });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    stubStreamPay('sp_gp');
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);
    admin = (await accountAs(http, prisma, codes, 'ADMIN', 'gp-admin@ops.test')).token;
    await setGuidanceEnabled(http, admin, true);
    await publishRichTrack();
    packageId = await publishPackage(http, admin, 'gp-pro', 'PRO', 4);
    const m = await seededAccount(app, prisma, 'gp-mentor@ops.test', 'MENTOR', 'مرشد المراحل');
    const res = await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({ userId: m.id, families: ['PROGRAMMING'], trackIds: [trackId], maxActive: 30, eligibility: verifiedMentorEligibility([trackId], ['L1', 'L2']) })
      .expect(201);
    mentor = { ...m, guidanceId: unwrap<{ id: string }>(res.body).id };
    other = await seededAccount(app, prisma, 'gp-other@ops.test', 'MENTOR', 'مرشد آخر');
  }, 300_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  it('اعتماد الخطة يفتح الأولى وحدها، والمقفلة بلا محتوى، والتسليم بعد البدء وبدليل من أنواع المرحلة', async () => {
    const s = await activeStudent('open');
    const o = await overview(s.token, s.enrollmentId);
    expect(o.milestones.map((m) => [m.milestoneId, m.status])).toEqual([
      [milestone.m1, 'AVAILABLE'],
      [milestone.m3, 'LOCKED'],
    ]);
    // بلا دليل ⇒ «غير مقاس» لا صفر.
    expect(o.skills.map((k) => k.level)).toEqual([null, null]);
    expect((await detail(s.token, s.enrollmentId, 'm3')).content).toBeNull();
    expect((await detail(s.token, s.enrollmentId, 'm1')).content?.title).toBe('الأساس');
    // مرحلة خارج الخطة لا وجود لها عند الطالب.
    await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/milestones/${milestone.m2}`), s.token).expect(404);

    await start(s, 'm3').expect(409);
    await submit(s, 'm1').expect(409);
    await start(s, 'm1').expect(200);
    await start(s, 'm1').expect(409);
    await submit(s, 'm1', { evidence: [{ type: 'DEMO_LINK', url: 'https://example.com/demo' }] }).expect(422);
    await submit(s, 'm1', { evidence: [{ type: 'GIT_COMMIT', url: 'https://169.254.169.254/x', commitSha: 'a1b2c3d4e5f6' }] }).expect(400);
    await submit(s, 'm1').expect(201);
    await submit(s, 'm1').expect(409);
    expect((await detail(s.token, s.enrollmentId, 'm1')).progress).toMatchObject({ status: 'SUBMITTED', attemptsUsed: 1, attemptsAllowed: 3 });

    // طالب آخر يغيّر enrollmentId: لا بيانات ولا أثر.
    const intruder = await seededAccount(app, prisma, 'gp-intruder@gp.test', 'STUDENT');
    await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/progress`), intruder.token).expect(404);
    await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/milestones/${milestone.m1}`), intruder.token).expect(404);
    await start(s, 'm3', intruder.token).expect(404);
    await submit(s, 'm1', { evidence }, intruder.token).expect(404);

    expect(await prisma.notification.count({ where: { userId: mentor.id, title: 'تسليم مرحلة ينتظر مراجعتك', data: { path: ['enrollmentId'], equals: s.enrollmentId } } })).toBe(1);

    // سجلّ الانتقالات للإضافة فقط — في القاعدة نفسها.
    const event = await prisma.guidanceProgressEvent.findFirstOrThrow({ where: { progress: { enrollmentId: s.enrollmentId } } });
    await expect(prisma.guidanceProgressEvent.update({ where: { id: event.id }, data: { note: 'عبث' } })).rejects.toThrow(/append-only/);
    await expect(prisma.guidanceProgressEvent.delete({ where: { id: event.id } })).rejects.toThrow(/append-only/);
  });

  it('المراجعة: المعيَّن وحده، والحرج وحدّ النجاح يقيّدان المرشد، والاجتياز يفتح التالية ويسجّل الدليل (AC-07)', async () => {
    const s = await activeStudent('review');
    await start(s, 'm1').expect(200);
    const first = await submitted(s, 'm1');

    const queue = unwrap<{ submissionId: string; kind: string; underReview: boolean }[]>(
      (await auth(http().get('/api/guidance/mentor/reviews'), mentor.token).expect(200)).body,
    );
    expect(queue.find((q) => q.submissionId === first)).toMatchObject({ kind: 'MILESTONE', underReview: false });
    await auth(http().get('/api/guidance/mentor/reviews'), other.token).expect(404);

    // مرشد غير معيَّن: لا يُكشف وجود التسليم. والأدمن يقرأ ولا يراجع.
    await auth(http().get(`/api/guidance/mentor/submissions/${first}`), other.token).expect(404);
    await review(first, 'PASSED', [3, 3], other.token).expect(404);
    await auth(http().post(`/api/guidance/mentor/submissions/${first}/start-review`), other.token).expect(404);
    await auth(http().get(`/api/guidance/mentor/submissions/${first}`), admin).expect(200);
    await review(first, 'PASSED', [3, 3], admin).expect(403);

    await auth(http().post(`/api/guidance/mentor/submissions/${first}/start-review`), mentor.token).expect(200);
    await auth(http().post(`/api/guidance/mentor/submissions/${first}/start-review`), mentor.token).expect(409);
    expect((await detail(s.token, s.enrollmentId, 'm1')).progress.status).toBe('UNDER_REVIEW');

    // المرشد لا يُجيز ما لا يجيزه معيار المسار.
    const critical = await review(first, 'PASSED', [1, 4]).expect(422);
    expect(JSON.stringify(critical.body)).toContain('حرج');
    await review(first, 'PASSED', [2, 2]).expect(422);
    await auth(http().post(`/api/guidance/mentor/submissions/${first}/review`), mentor.token)
      .send({ decision: 'PASSED', scores: [], feedback: FEEDBACK })
      .expect(400);
    expect(await prisma.guidanceReview.count({ where: { submissionId: first } })).toBe(0);

    const dueAt = new Date(Date.now() + 72 * HOUR).toISOString();
    await review(first, 'CHANGES_REQUESTED', [1, 4], mentor.token, { dueAt, internalNotes: 'ملاحظة داخلية سرّية' }).expect(200);
    await review(first, 'PASSED', [3, 3]).expect(409);

    let d = await detail(s.token, s.enrollmentId, 'm1');
    expect(d.progress).toMatchObject({ status: 'CHANGES_REQUESTED', attemptsUsed: 1 });
    expect(d.submissions[0]!.review).toMatchObject({ decision: 'CHANGES_REQUESTED', feedback: FEEDBACK });
    expect(new Date(d.submissions[0]!.review!.dueAt!).toISOString()).toBe(dueAt);
    expect(JSON.stringify(d)).not.toContain('سرّية');
    expect(d.actions).toMatchObject({ canSubmit: true, attemptsLeft: 2, canAppeal: true });
    // طلب التعديل لا يفتح التالية ولا يرفع مهارة.
    let o = await overview(s.token, s.enrollmentId);
    expect(o.milestones[1]!.status).toBe('LOCKED');
    expect(o.skills.every((k) => k.level === null)).toBe(true);

    const second = await submitted(s, 'm1');
    expect(unwrap<{ passed: boolean }>((await review(second, 'PASSED', [4, 4]).expect(200)).body).passed).toBe(true);

    o = await overview(s.token, s.enrollmentId);
    expect(o.passed).toBe(1);
    expect(o.milestones.map((m) => m.status)).toEqual(['PASSED', 'AVAILABLE']);
    // ١٠٠٪ ⇒ المستوى ٤، ولا يتجاوز المستهدف (٣ للأولى و٤ للثانية) — وكل مهارة تُتتبَّع إلى تسليمها.
    expect(o.skills.map((k) => [k.targetLevel, k.level])).toEqual([
      [3, 3],
      [4, 4],
    ]);
    expect(o.skills.every((k) => k.evidence.length === 1 && k.evidence[0]!.submissionId === second)).toBe(true);
    await submit(s, 'm1').expect(409);

    d = await detail(s.token, s.enrollmentId, 'm1');
    expect(d.submissions.map((x) => [x.attempt, x.review?.decision])).toEqual([
      [2, 'PASSED'],
      [1, 'CHANGES_REQUESTED'],
    ]);
    expect(await prisma.notification.count({ where: { userId: s.id, title: 'اجتزت مرحلة «الأساس»' } })).toBe(1);
    expect(await prisma.guidanceAudit.count({ where: { entityId: second, action: 'milestone.review.pass' } })).toBe(1);
  });

  it('ثلاث محاولات ثم تدخّل المرشد: لا تسليم رابع بلا محاولة ممنوحة بسبب موثَّق', async () => {
    const s = await activeStudent('attempts');
    await start(s, 'm1').expect(200);
    const { progressId } = (await overview(s.token, s.enrollmentId)).milestones[0]!;
    const grant = (body: object = { reason: 'راجعنا معاً أساسيات الاختبارات في جلسة علاجية' }, token = mentor.token) =>
      auth(http().post(`/api/guidance/mentor/progress/${progressId}/grant-attempt`), token).send(body);

    for (let attempt = 1; attempt <= 3; attempt++) {
      const id = await submitted(s, 'm1');
      await review(id, 'CHANGES_REQUESTED', [1, 2]).expect(200);
      // لا رفع للحدّ قبل استنفاده.
      if (attempt < 3) await grant().expect(409);
    }
    await submit(s, 'm1').expect(409);
    expect((await detail(s.token, s.enrollmentId, 'm1')).actions).toMatchObject({ canSubmit: false, attemptsLeft: 0 });

    await grant({}, other.token).expect(404);
    await grant(undefined, other.token).expect(404);
    await grant(undefined, admin).expect(403);
    await grant({ reason: 'قصير' }).expect(400);
    await grant().expect(200);
    await grant().expect(409);

    const d = await detail(s.token, s.enrollmentId, 'm1');
    expect(d.progress).toMatchObject({ status: 'CHANGES_REQUESTED', attemptsUsed: 3, attemptsAllowed: 4 });
    expect(d.actions).toMatchObject({ canSubmit: true, attemptsLeft: 1 });
    await submit(s, 'm1').expect(201);
    expect(await prisma.guidanceSubmission.count({ where: { enrollmentId: s.enrollmentId, kind: 'MILESTONE' } })).toBe(4);

    expect(await prisma.guidanceAudit.count({ where: { entityId: d.progress.progressId, action: 'milestone.attempt.grant' } })).toBe(1);
    expect(await prisma.guidanceProgressEvent.count({ where: { progressId: d.progress.progressId, kind: 'attempt-granted' } })).toBe(1);
    // محاولات المرحلة ليست من رصيد الباقة.
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: s.enrollmentId, type: { in: ['RESERVE', 'CONSUME'] }, key: 'project.resubmission_cycles' } })).toBe(0);
  });

  it('الاعتراض: مرة على آخر طلب تعديل، يوقف التسليم حتى البتّ، ويبتّ فيه الأدمن لا المرشد', async () => {
    const s = await activeStudent('appeal');
    await start(s, 'm1').expect(200);
    const first = await submitted(s, 'm1');
    await review(first, 'CHANGES_REQUESTED', [1, 3]).expect(200);
    const reviewId = (await detail(s.token, s.enrollmentId, 'm1')).submissions[0]!.review!.id;
    const reason = 'الاختبارات موجودة في مجلد tests وتغطي المسار السعيد كاملاً';
    const appeal = (id: string, token = s.token, body: object = { reason }) =>
      auth(http().post(`/api/guidance/reviews/${id}/appeal`), token).send(body);

    const intruder = await seededAccount(app, prisma, 'gp-appeal-intruder@gp.test', 'STUDENT');
    await appeal(reviewId, intruder.token).expect(404);
    await appeal(reviewId, s.token, { reason: 'قصير' }).expect(400);
    const appealId = unwrap<{ appealId: string }>((await appeal(reviewId).expect(201)).body).appealId;
    await appeal(reviewId).expect(409);
    // لا تُحرق محاولة والاعتراض قائم.
    await submit(s, 'm1').expect(409);
    expect((await detail(s.token, s.enrollmentId, 'm1')).actions).toMatchObject({ appealOpen: true, canSubmit: false, canAppeal: false });

    const open = unwrap<{ id: string; reason: string; milestoneTitle: string; mentor: { fullName: string } }[]>(
      (await auth(http().get('/api/guidance/admin/appeals?status=OPEN'), admin).expect(200)).body,
    );
    expect(open.find((a) => a.id === appealId)).toMatchObject({ reason, milestoneTitle: 'الأساس', mentor: { fullName: 'مرشد المراحل' } });
    await auth(http().get('/api/guidance/admin/appeals?status=NOPE'), admin).expect(400);
    // المرشد الذي راجع لا يبتّ في الاعتراض على مراجعته.
    await auth(http().get('/api/guidance/admin/appeals'), mentor.token).expect(403);
    const resolve = (id: string, decision: string, token = admin) =>
      auth(http().post(`/api/guidance/admin/appeals/${id}/resolve`), token).send({ decision, resolution: 'راجعنا الدليل مقابل معايير الـRubric بنداً بنداً' });
    await resolve(appealId, 'OVERTURNED', mentor.token).expect(403);

    await resolve(appealId, 'UPHELD').expect(200);
    await resolve(appealId, 'OVERTURNED').expect(409);
    let d = await detail(s.token, s.enrollmentId, 'm1');
    expect(d.progress.status).toBe('CHANGES_REQUESTED');
    expect(d.submissions[0]!.review!.appeal).toMatchObject({ status: 'UPHELD' });
    // اعتراض واحد لكل مراجعة.
    await appeal(reviewId).expect(409);

    const second = await submitted(s, 'm1');
    await review(second, 'CHANGES_REQUESTED', [1, 3]).expect(200);
    d = await detail(s.token, s.enrollmentId, 'm1');
    const secondReview = d.submissions[0]!.review!.id;
    // المراجعة القديمة ليست آخر مراجعة.
    await appeal(reviewId).expect(409);
    const secondAppeal = unwrap<{ appealId: string }>((await appeal(secondReview).expect(201)).body).appealId;
    await resolve(secondAppeal, 'OVERTURNED').expect(200);

    const o = await overview(s.token, s.enrollmentId);
    expect(o.milestones.map((m) => m.status)).toEqual(['PASSED', 'AVAILABLE']);
    expect(o.skills.every((k) => k.level === 3 && k.evidence[0]!.submissionId === second)).toBe(true);
    await submit(s, 'm1').expect(409);
    expect(await prisma.notification.count({ where: { userId: s.id, title: 'قُبل اعتراضك واجتزت «الأساس»' } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: mentor.id, title: 'قُبل اعتراض على مراجعتك', data: { path: ['appealId'], equals: secondAppeal } } })).toBe(1);
    expect(await prisma.guidanceAudit.count({ where: { entityId: secondAppeal, action: 'appeal.overturn' } })).toBe(1);
  });

  it('التزامن: تسليمان معاً يحرقان محاولة واحدة، ومراجعتان معاً تُسجَّل واحدة وتُفتح التالية مرة', async () => {
    const s = await activeStudent('race');
    await start(s, 'm1').expect(200);
    const submits = await Promise.all([submit(s, 'm1'), submit(s, 'm1'), submit(s, 'm1')]);
    expect(submits.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    const row = (await overview(s.token, s.enrollmentId)).milestones[0]!;
    expect(row).toMatchObject({ status: 'SUBMITTED', attemptsUsed: 1 });
    const submission = await prisma.guidanceSubmission.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId, kind: 'MILESTONE' } });

    const reviews = await Promise.all([review(submission.id, 'PASSED', [3, 3]), review(submission.id, 'PASSED', [3, 3])]);
    expect(reviews.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.guidanceReview.count({ where: { submissionId: submission.id } })).toBe(1);
    expect(await prisma.guidanceSkillEvidence.count({ where: { enrollmentId: s.enrollmentId } })).toBe(2);
    const next = (await overview(s.token, s.enrollmentId)).milestones[1]!;
    expect(next.status).toBe('AVAILABLE');
    expect(await prisma.guidanceProgressEvent.count({ where: { progressId: next.progressId, kind: 'unlocked' } })).toBe(1);

    const starts = await Promise.all([start(s, 'm3'), start(s, 'm3')]);
    expect(starts.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.guidanceProgressEvent.count({ where: { progressId: next.progressId, kind: 'started' } })).toBe(1);
  });

  it('تعديل الخطة يحفظ ما بدأه الطالب، وانتهاء المدة يوقف العمل ويبقي القراءة، والمفتاح المطفأ 404', async () => {
    const s = await activeStudent('bounds', ['m1', 'm2', 'm3']);
    await start(s, 'm1').expect(200);
    const first = await submitted(s, 'm1');

    // إصدار جديد يعيد الترتيب ويُخرج الاختيارية: ما بدأه الطالب لا يُمسّ، والأولى الجديدة تُفتح.
    await approvePlan(s, [milestone.m3!, milestone.m1!], 'قدّمنا المتقدم لاستعداد الطالب وأخرجنا الإثراء');
    const o = await overview(s.token, s.enrollmentId);
    expect(o.milestones.map((m) => [m.milestoneId, m.position, m.status])).toEqual([
      [milestone.m3, 1, 'AVAILABLE'],
      [milestone.m1, 2, 'SUBMITTED'],
    ]);
    const removed = await prisma.guidanceMilestoneProgress.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId, milestoneId: milestone.m2 } });
    expect(removed).toMatchObject({ inPlan: false, status: 'LOCKED' });
    // ما خرج من الخطة بلا تسليم لا يبقى ظاهراً للطالب.
    await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/milestones/${milestone.m2}`), s.token).expect(404);
    await start(s, 'm2').expect(404);
    // تسليم ما قبل التعديل يُراجع كما هو.
    await review(first, 'PASSED', [3, 3]).expect(200);

    // AC-13: نهاية المدة توقف البدء والتسليم، والتقرير والأدلة تبقى مقروءة.
    const dates = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: s.enrollmentId } });
    await prisma.guidanceEnrollment.update({ where: { id: s.enrollmentId }, data: { endsAt: new Date(Date.now() - HOUR) } });
    try {
      await start(s, 'm3').expect(404);
      const after = await overview(s.token, s.enrollmentId);
      expect(after.passed).toBe(1);
      expect((await detail(s.token, s.enrollmentId, 'm3')).actions).toMatchObject({ canStart: false, canSubmit: false });
    } finally {
      await prisma.guidanceEnrollment.update({ where: { id: s.enrollmentId }, data: { endsAt: dates.endsAt } });
    }
    await start(s, 'm3').expect(200);

    // المرشد يرى تقدّم طالبه، وغيره لا، والأدمن يقرأ.
    const view = (token: string) => auth(http().get(`/api/guidance/mentor/enrollments/${s.enrollmentId}/progress`), token);
    expect(unwrap<{ student: { fullName: string } }>((await view(mentor.token).expect(200)).body).student.fullName).toBe('طالب bounds');
    await view(other.token).expect(404);
    await view(admin).expect(200);

    await setGuidanceEnabled(http, admin, false);
    try {
      await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/progress`), s.token).expect(404);
      await auth(http().get('/api/guidance/mentor/reviews'), mentor.token).expect(404);
      await auth(http().get('/api/guidance/admin/appeals'), admin).expect(404);
      await submit(s, 'm3').expect(404);
    } finally {
      await setGuidanceEnabled(http, admin, true);
    }
  });
});
