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
 * التحدي الأساسي واعتماد الخطة على قاعدة وتطبيق حقيقيين (§15–§18، AC-03/05/06).
 *
 * ما لا تثبته الوحدة: المُشغّلان في القاعدة (الدليل ثابت، وبنود الخطة مجمّدة خارج
 * المسودة)، والتزامن المتفائل بين المرشد والطالب، وبدء المدة باعتماد الخطة وحده،
 * وأن نشر إصدار جديد للمسار لا يمسّ خطة طالب قائم.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;
const HOUR = 3_600_000;

type Journey = {
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  baseline: { id: string; title: string } | null;
  submissions: { id: string; status: string; review: { feedback: string; internalNotes?: string; startLevelKey: string } | null }[];
  steps: { diagnosisDone: boolean; baselineAssessed: boolean; planInPreparation: boolean; planApproved: boolean };
  plans: { id: string; status: string; revision: number; version: number; reason: string | null; items: { milestoneId: string; title: string }[]; load: { totalHours: number; weeksNeeded: number | null } }[];
};
type MentorJourney = Journey & {
  levels: { key: string }[];
  template: { id: string; title: string; isRequired: boolean }[];
  baseline: { id: string; criteria: { id: string; title: string }[] } | null;
  plans: (Journey['plans'][number] & { summary: string })[];
};

describeE2E('التحدي الأساسي واعتماد الخطة (e2e)', () => {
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

  const evidence = [{ type: 'GIT_COMMIT', url: 'https://github.com/student/baseline', commitSha: 'a1b2c3d4e5f6' }];

  /** مسار بمستويين وثلاث مراحل (الثانية اختيارية) وRubric بمعيارين. */
  async function publishRichTrack() {
    const skills: string[] = [];
    for (const slug of ['gj-http', 'gj-sql']) {
      const res = await auth(http().post('/api/guidance/admin/skills'), admin).send({ slug, name: `مهارة ${slug}` }).expect(201);
      skills.push(unwrap<{ id: string }>(res.body).id);
    }
    const created = await auth(http().post('/api/guidance/admin/tracks'), admin)
      .send({ slug: 'gj-backend', title: 'مسار الرحلة', family: 'PROGRAMMING' })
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
        ? [{ key: 'gj-baseline', title: 'التحدي الأساسي', prompt: 'ابنِ واجهة REST صغيرة', evidenceTypes: ['GIT_COMMIT'], rubricKey: 'r', isBaseline: true }]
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
          { skillId: skills[1], levelKey: 'L2', targetLevel: 3 },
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
      .send({ launchState: 'OPEN', emergencyDisabled: false, reason: 'مسار رحلة اختبار منشور ومتاح صراحة في قاعدة معزولة' }).expect(200);
    for (const row of await prisma.guidanceMilestone.findMany({ where: { versionId } })) milestone[row.key] = row.id;
  }

  async function assignedStudent(name: string) {
    const s = await seededAccount(app, prisma, `${name}@gj.test`, 'STUDENT', `طالب ${name}`);
    const e = await paidEnrollment(http, prisma, s.token, packageId, trackId);
    await auth(http().post(`/api/guidance/admin/enrollments/${e.enrollmentId}/assign`), admin)
      .send({ mentorId: mentor.guidanceId, replaceMentorId: null, reason: 'مؤهَّل للمسار وسعته تسمح', requirements: MENTOR_REQUIREMENTS })
      .expect(200);
    return { ...s, ...e };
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

  const studentJourney = async (token: string, enrollmentId: string) =>
    unwrap<Journey>((await auth(http().get(`/api/guidance/enrollments/${enrollmentId}/journey`), token).expect(200)).body);
  const mentorJourney = async (enrollmentId: string, token = mentor.token) =>
    unwrap<MentorJourney>((await auth(http().get(`/api/guidance/mentor/enrollments/${enrollmentId}/journey`), token).expect(200)).body);

  async function assess(enrollmentId: string, studentToken: string, startLevelKey = 'L1') {
    await auth(http().post(`/api/guidance/enrollments/${enrollmentId}/baseline`), studentToken).send({ evidence }).expect(201);
    const j = await mentorJourney(enrollmentId);
    await auth(http().post(`/api/guidance/mentor/submissions/${j.submissions[0]!.id}/baseline-review`), mentor.token)
      .send({
        startLevelKey,
        scores: j.baseline!.criteria.map((c) => ({ criterionId: c.id, level: 3 })),
        feedback: 'بداية جيدة في بناء الواجهة، والاختبارات تحتاج عملاً',
        internalNotes: 'ملاحظة داخلية سرّية',
      })
      .expect(200);
  }

  const planPayload = (ids: string[], revision: number) => ({
    expectedRevision: revision,
    items: ids.map((id, i) => ({ milestoneId: id, targetWeek: i + 1 })),
    summary: 'نبني الأساس ثم المستوى المتقدم بمخرج قابل للتقييم في كل مرحلة',
  });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    stubStreamPay('sp_gj');
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);
    admin = (await accountAs(http, prisma, codes, 'ADMIN', 'gj-admin@ops.test')).token;
    await setGuidanceEnabled(http, admin, true);
    await publishRichTrack();
    packageId = await publishPackage(http, admin, 'gj-pro', 'PRO', 4);
    const m = await seededAccount(app, prisma, 'gj-mentor@ops.test', 'MENTOR', 'مرشد الرحلة');
    const res = await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({ userId: m.id, families: ['PROGRAMMING'], trackIds: [trackId], maxActive: 30, eligibility: verifiedMentorEligibility([trackId], ['L1', 'L2']) })
      .expect(201);
    mentor = { ...m, guidanceId: unwrap<{ id: string }>(res.body).id };
    other = await seededAccount(app, prisma, 'gj-other@ops.test', 'MENTOR', 'مرشد آخر');
  }, 300_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  it('التسليم: https عام وحده، والكود بـcommit ثابت، وتسليم واحد ينتظر المراجعة', async () => {
    const s = await assignedStudent('evidence');
    const send = (body: unknown) => auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/baseline`), s.token).send(body);
    await send({ evidence: [{ type: 'DEMO_LINK', url: 'http://example.com/demo' }] }).expect(400);
    await send({ evidence: [{ type: 'DEMO_LINK', url: 'https://localhost/demo' }] }).expect(400);
    await send({ evidence: [{ type: 'DEMO_LINK', url: 'https://169.254.169.254/latest' }] }).expect(400);
    await send({ evidence: [{ type: 'GIT_COMMIT', url: 'https://github.com/x/y' }] }).expect(400);
    await send({ evidence }).expect(201);
    await send({ evidence }).expect(409);

    const intruder = await seededAccount(app, prisma, 'gj-intruder@gj.test', 'STUDENT');
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/baseline`), intruder.token).send({ evidence }).expect(404);
    await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/journey`), intruder.token).expect(404);

    // AC-06: الدليل ثابت في القاعدة نفسها لا في الكود وحده.
    const submission = await prisma.guidanceSubmission.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId } });
    await expect(
      prisma.guidanceSubmission.update({ where: { id: submission.id }, data: { evidence: [{ type: 'DEMO_LINK', url: 'https://evil.test' }] } }),
    ).rejects.toThrow(/immutable/);
  });

  it('المراجعة: المرشد المعيَّن وحده، كل المعايير، مستوى من المسار — والطالب يرى الملاحظة لا الداخلي', async () => {
    const s = await assignedStudent('review');
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/baseline`), s.token).send({ evidence }).expect(201);
    const j = await mentorJourney(s.enrollmentId);
    const id = j.submissions[0]!.id;
    const review = (body: object, token = mentor.token) =>
      auth(http().post(`/api/guidance/mentor/submissions/${id}/baseline-review`), token).send({
        startLevelKey: 'L1',
        scores: j.baseline!.criteria.map((c) => ({ criterionId: c.id, level: 2 })),
        feedback: 'بداية جيدة في بناء الواجهة، والاختبارات تحتاج عملاً',
        internalNotes: 'ملاحظة داخلية سرّية',
        ...body,
      });
    // مرشد غير معيَّن: لا يُكشف وجود التسليم.
    await review({}, other.token).expect(404);
    await auth(http().get(`/api/guidance/mentor/enrollments/${s.enrollmentId}/journey`), other.token).expect(404);
    await review({ scores: [{ criterionId: j.baseline!.criteria[0]!.id, level: 2 }] }).expect(400);
    await review({ startLevelKey: 'L9' }).expect(400);
    await review({}).expect(200);
    await review({}).expect(409);

    const sj = await studentJourney(s.token, s.enrollmentId);
    expect(sj.steps.baselineAssessed).toBe(true);
    expect(sj.submissions[0]!.review).toMatchObject({ startLevelKey: 'L1', feedback: expect.stringContaining('بداية جيدة') });
    expect(JSON.stringify(sj)).not.toContain('سرّية');
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/baseline`), s.token).send({ evidence }).expect(409);
    expect(await prisma.notification.count({ where: { userId: s.id, title: 'قيّم مرشدك تحدّيك الأساسي' } })).toBe(1);
  });

  it('الخطة لا تُبنى قبل التشخيص وتقييم التحدي، وتبدأ من القالب ولا تُسقط الإلزامي', async () => {
    const s = await assignedStudent('plan');
    const create = (body: object = {}) => auth(http().post(`/api/guidance/mentor/enrollments/${s.enrollmentId}/plans`), mentor.token).send(body);
    await create().expect(409);
    await completeDiagnosis(s.token, s.enrollmentId);
    await create().expect(409);
    await assess(s.enrollmentId, s.token, 'L1');
    const planId = unwrap<{ planId: string }>((await create().expect(201)).body).planId;
    await create().expect(409);

    const draft = (await mentorJourney(s.enrollmentId)).plans[0]!;
    expect(draft.items.map((i) => i.milestoneId)).toEqual([milestone.m1, milestone.m2, milestone.m3]);
    // المسودة لا تظهر للطالب — يرى أنها قيد الإعداد فقط.
    const sj = await studentJourney(s.token, s.enrollmentId);
    expect(sj.plans).toEqual([]);
    expect(sj.steps.planInPreparation).toBe(true);

    const put = (body: object) => auth(http().put(`/api/guidance/mentor/plans/${planId}`), mentor.token).send(body);
    const invalid = await put(planPayload([milestone.m1!, milestone.m2!], 0)).expect(422);
    expect(JSON.stringify(invalid.body)).toContain('إلزامية');
    await put(planPayload([milestone.m1!, milestone.m3!], 5)).expect(409);
    const saved = unwrap<{ revision: number }>((await put(planPayload([milestone.m3!, milestone.m1!], 0)).expect(200)).body);
    expect(saved.revision).toBe(1);
    expect((await mentorJourney(s.enrollmentId)).plans[0]!.items.map((i) => i.milestoneId)).toEqual([milestone.m3, milestone.m1]);
  });

  it('الاقتراح والاعتماد: الطالب يرى الخطة قبل اعتمادها، والمدة تبدأ بالاعتماد وحده (AC-03)', async () => {
    const s = await assignedStudent('approve');
    await completeDiagnosis(s.token, s.enrollmentId);
    await assess(s.enrollmentId, s.token);
    const planId = unwrap<{ planId: string }>((await auth(http().post(`/api/guidance/mentor/enrollments/${s.enrollmentId}/plans`), mentor.token).send({}).expect(201)).body).planId;
    await auth(http().post(`/api/guidance/mentor/plans/${planId}/propose`), mentor.token).send({ expectedRevision: 0 }).expect(422);
    await auth(http().put(`/api/guidance/mentor/plans/${planId}`), mentor.token).send(planPayload([milestone.m1!, milestone.m3!], 0)).expect(200);
    await auth(http().post(`/api/guidance/mentor/plans/${planId}/propose`), mentor.token).send({ expectedRevision: 1 }).expect(200);
    await auth(http().put(`/api/guidance/mentor/plans/${planId}`), mentor.token).send(planPayload([milestone.m1!, milestone.m3!], 2)).expect(409);

    let sj = await studentJourney(s.token, s.enrollmentId);
    expect(sj.plans[0]).toMatchObject({ status: 'PROPOSED', revision: 2, load: { totalHours: 24 } });
    expect(sj).toMatchObject({ status: 'DIAGNOSIS', startsAt: null, endsAt: null });

    // طلب تعديل يعيدها مسودة للمرشد.
    await auth(http().post(`/api/guidance/plans/${planId}/request-changes`), s.token).send({ expectedRevision: 2, note: 'أريد البدء بالمرحلة المتقدمة' }).expect(200);
    const back = (await mentorJourney(s.enrollmentId)).plans[0]!;
    expect(back).toMatchObject({ status: 'DRAFT', revision: 3 });
    await auth(http().put(`/api/guidance/mentor/plans/${planId}`), mentor.token).send(planPayload([milestone.m3!, milestone.m1!], 3)).expect(200);
    await auth(http().post(`/api/guidance/mentor/plans/${planId}/propose`), mentor.token).send({ expectedRevision: 4 }).expect(200);

    const results = await Promise.all([
      auth(http().post(`/api/guidance/plans/${planId}/approve`), s.token).send({ expectedRevision: 5 }),
      auth(http().post(`/api/guidance/plans/${planId}/approve`), s.token).send({ expectedRevision: 5 }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    sj = await studentJourney(s.token, s.enrollmentId);
    expect(sj.status).toBe('ACTIVE');
    const starts = new Date(sj.startsAt!).getTime();
    expect(Math.abs(starts - Date.now())).toBeLessThan(60_000);
    const expectedEnd = new Date(starts); expectedEnd.setUTCMonth(expectedEnd.getUTCMonth() + 1);
    expect(new Date(sj.endsAt!).getTime()).toBe(expectedEnd.getTime());
    expect(sj.plans[0]).toMatchObject({ status: 'ACTIVE' });

    // البنود مجمّدة بعد خروج الخطة من المسودة — في القاعدة نفسها.
    const item = await prisma.guidancePlanItem.findFirstOrThrow({ where: { planId } });
    await expect(prisma.guidancePlanItem.update({ where: { id: item.id }, data: { title: 'عبث' } })).rejects.toThrow(/frozen/);
  });

  it('تعديل الخطة المعتمدة: إصدار بسبب يراه الطالب، والمدة لا تتغيّر، ونشر المسار لا يمسّ الخطة (AC-05)', async () => {
    const s = await assignedStudent('revise');
    await completeDiagnosis(s.token, s.enrollmentId);
    await assess(s.enrollmentId, s.token);
    const first = unwrap<{ planId: string }>((await auth(http().post(`/api/guidance/mentor/enrollments/${s.enrollmentId}/plans`), mentor.token).send({}).expect(201)).body).planId;
    await auth(http().put(`/api/guidance/mentor/plans/${first}`), mentor.token).send(planPayload([milestone.m1!, milestone.m3!], 0)).expect(200);
    await auth(http().post(`/api/guidance/mentor/plans/${first}/propose`), mentor.token).send({ expectedRevision: 1 }).expect(200);
    await auth(http().post(`/api/guidance/plans/${first}/approve`), s.token).send({ expectedRevision: 2 }).expect(200);
    const before = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: s.enrollmentId } });

    // الأدمن ينشر إصداراً جديداً للمسار — الطالب القائم على إصداره وخطته.
    const next = unwrap<{ id: string }>((await auth(http().post(`/api/guidance/admin/tracks/${trackId}/versions`), admin).expect(201)).body);
    for (const action of ['SUBMIT', 'APPROVE', 'PUBLISH']) {
      await auth(http().post(`/api/guidance/admin/versions/${next.id}/transition`), admin).send({ action }).expect(200);
    }
    const afterPublish = await mentorJourney(s.enrollmentId);
    expect(afterPublish.plans[0]!.items.map((i) => i.milestoneId)).toEqual([milestone.m1, milestone.m3]);
    expect(afterPublish.template.map((m) => m.id)).toEqual([milestone.m1, milestone.m2, milestone.m3]);
    expect((await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: s.enrollmentId } })).trackVersionId).toBe(versionId);

    await auth(http().post(`/api/guidance/mentor/enrollments/${s.enrollmentId}/plans`), mentor.token).send({}).expect(422);
    const second = unwrap<{ planId: string }>(
      (await auth(http().post(`/api/guidance/mentor/enrollments/${s.enrollmentId}/plans`), mentor.token).send({ reason: 'أضفنا مرحلة الإثراء لضعف ظهر في التسليم' }).expect(201)).body,
    ).planId;
    expect((await mentorJourney(s.enrollmentId)).plans[0]!.items.map((i) => i.milestoneId)).toEqual([milestone.m1, milestone.m3]);
    await auth(http().put(`/api/guidance/mentor/plans/${second}`), mentor.token).send(planPayload([milestone.m1!, milestone.m2!, milestone.m3!], 0)).expect(200);
    await auth(http().post(`/api/guidance/mentor/plans/${second}/propose`), mentor.token).send({ expectedRevision: 1 }).expect(200);
    const sj = await studentJourney(s.token, s.enrollmentId);
    expect(sj.plans.find((p) => p.status === 'PROPOSED')).toMatchObject({ version: 2, reason: 'أضفنا مرحلة الإثراء لضعف ظهر في التسليم' });
    await auth(http().post(`/api/guidance/plans/${second}/approve`), s.token).send({ expectedRevision: 2 }).expect(200);

    const plans = await prisma.guidancePlan.findMany({ where: { enrollmentId: s.enrollmentId }, orderBy: { version: 'asc' } });
    expect(plans.map((p) => p.status)).toEqual(['SUPERSEDED', 'ACTIVE']);
    const after = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: s.enrollmentId } });
    expect([after.startsAt?.getTime(), after.endsAt?.getTime()]).toEqual([before.startsAt?.getTime(), before.endsAt?.getTime()]);
  });

  it('الأدمن يقرأ الرحلة ولا يراجع، والمفتاح المطفأ 404', async () => {
    const s = await assignedStudent('admin-read');
    expect((await mentorJourney(s.enrollmentId, admin)).student.fullName).toBe('طالب admin-read');
    await auth(http().post(`/api/guidance/mentor/enrollments/${s.enrollmentId}/plans`), admin).send({}).expect(403);
    await setGuidanceEnabled(http, admin, false);
    try {
      await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/journey`), s.token).expect(404);
      await auth(http().get(`/api/guidance/mentor/enrollments/${s.enrollmentId}/journey`), mentor.token).expect(404);
    } finally {
      await setGuidanceEnabled(http, admin, true);
    }
  });
});
