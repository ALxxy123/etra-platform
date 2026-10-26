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
import { historicalUltimateEnrollment, historicalUltimatePackage } from './guidance-legacy-fixtures';

/**
 * التخرج والشهادة والتقرير على قاعدة وتطبيق حقيقيين (§21، AC-07).
 *
 * ما لا تثبته الوحدة: أن الشهادة لا تصدر إلا بالشروط كلها تحت قفل الاشتراك (لا بانتهاء
 * المدة ولا بسداد الرسوم)، وأن هويتها ثابتة في القاعدة نفسها والإلغاء وسمٌ لا حذف، وأن
 * صفحة التحقق العامة لا تكشف إلا بيانات محدودة.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;
const HOUR = 3_600_000;
const CYCLES = 'project.resubmission_cycles';

type Student = { token: string; id: string; enrollmentId: string };
type Report = {
  status: string;
  sections: { rubricDetail: boolean; career: boolean };
  checks: { key: string; met: boolean; hint: string | null }[];
  skills: { name: string; before: number | null; after: number | null; evidence: string[] }[];
  outputs: { title: string }[];
  rubric: { title: string; scorePercent: number }[] | null;
  project: { title: string; status: string; review: { scorePercent: number } | null; defenseNotes: string | null } | null;
  assessment: { summary: string; assessor: string; readiness: string | null; recommendation: string | null; verification: string | null } | null;
  certificate: { id: string; number: string; verifyCode: string; title: string; holderName: string; revokedAt: string | null } | null;
};

describeE2E('التخرج والشهادة والتقرير (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin = '';
  let trackId = '';
  let versionId = '';
  let milestoneId = '';
  let rubricId = '';
  let criterionId = '';
  let packages = { basic: '', pro: '', ultimate: '' };
  let mentor = { token: '', id: '', guidanceId: '' };
  let other = { token: '', id: '' };
  let nextHour = 60;

  const evidence = [{ type: 'GIT_COMMIT', url: 'https://github.com/student/work', commitSha: 'a1b2c3d4e5f6' }];
  const FEEDBACK = 'العمل يحقق شروط القبول، والاختبارات تثبت السلوك المطلوب بوضوح';
  const ASSESSMENT = {
    summary: 'بنى خدمة حجز موثوقة باختبارات تثبت منع الحجز المزدوج، ووثّق قراراته.',
    developmentPoints: 'يحتاج تعميق المراقبة وقياس الأداء تحت الحمل.',
    verification: 'سألته عن سبب اختيار القيد الفريد وكيف يختبر التزامن — أجاب بثقة وأمثلة من كوده.',
  };

  async function completeSession(s: Student) {
    const start = new Date(Date.now() + nextHour++ * HOUR);
    start.setUTCMinutes(0, 0, 0);
    await auth(http().post('/api/guidance/mentor/slots'), mentor.token)
      .send({ startsAt: [start.toISOString()], minutes: 30, meetingUrl: 'https://meet.test/c' })
      .expect(201);
    const slot = await prisma.guidanceMentorSlot.findFirstOrThrow({ where: { mentorId: mentor.guidanceId, startAt: start } });
    const booked = await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/sessions`), s.token)
      .send({ slotId: slot.id, agenda: 'جلسة مع المرشد لمراجعة العمل' })
      .expect(201);
    const sessionId = unwrap<{ sessionId: string }>(booked.body).sessionId;
    const past = new Date(Date.now() - HOUR);
    await prisma.guidanceMentorSlot.update({ where: { id: slot.id }, data: { startAt: past, endAt: new Date(past.getTime() + 30 * 60_000) } });
    await prisma.guidanceSession.update({ where: { id: sessionId }, data: { startAt: past, endAt: new Date(past.getTime() + 30 * 60_000) } });
    await auth(http().post(`/api/guidance/mentor/sessions/${sessionId}/outcome`), mentor.token)
      .send({ outcome: 'COMPLETED', summary: 'راجعنا العمل وحدّدنا الخطوة التالية', nextSteps: 'أكمل المطلوب' })
      .expect(200);
    return sessionId;
  }

  /** البيع الحالي عبر HTTP؛ Ultimate عقد سابق ثابت، ثم الرحلة كلها عبر HTTP. */
  async function activeStudent(name: string, packageId = packages.pro): Promise<Student> {
    const account = await seededAccount(app, prisma, `${name}@gc.test`, 'STUDENT', `طالب ${name} العتيبي`);
    const e = packageId === packages.ultimate
      ? await historicalUltimateEnrollment(prisma, account.id, packageId, trackId)
      : await paidEnrollment(http, prisma, account.token, packageId, trackId);
    const s = { ...account, ...e };
    await auth(http().post(`/api/guidance/admin/enrollments/${s.enrollmentId}/assign`), admin)
      .send({ mentorId: mentor.guidanceId, replaceMentorId: null, reason: 'مؤهَّل للمسار وسعته تسمح', requirements: MENTOR_REQUIREMENTS })
      .expect(200);
    await completeSession(s);
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/baseline`), s.token).send({ evidence }).expect(201);
    const baseline = await prisma.guidanceSubmission.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId, kind: 'BASELINE' } });
    await auth(http().post(`/api/guidance/mentor/submissions/${baseline.id}/baseline-review`), mentor.token)
      .send({ startLevelKey: 'L1', scores: [{ criterionId, level: 3 }], feedback: FEEDBACK })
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

  async function passMilestone(s: Student) {
    const base = `/api/guidance/enrollments/${s.enrollmentId}/milestones/${milestoneId}`;
    await auth(http().post(`${base}/start`), s.token).expect(200);
    const id = unwrap<{ submissionId: string }>((await auth(http().post(`${base}/submissions`), s.token).send({ evidence }).expect(201)).body).submissionId;
    await auth(http().post(`/api/guidance/mentor/submissions/${id}/review`), mentor.token)
      .send({ decision: 'PASSED', scores: [{ criterionId, level: 4 }], feedback: FEEDBACK })
      .expect(200);
  }

  const projectSubmit = async (s: Student, stage: 'design' | 'submissions' = 'submissions') =>
    unwrap<{ submissionId: string }>(
      (await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/project/${stage}`), s.token).send({ evidence }).expect(201)).body,
    ).submissionId;
  const projectReview = (submissionId: string, decision: 'PASSED' | 'CHANGES_REQUESTED', level: number | null) =>
    auth(http().post(`/api/guidance/mentor/project-submissions/${submissionId}/review`), mentor.token).send({
      decision,
      scores: level === null ? [] : [{ criterionId, level }],
      feedback: FEEDBACK,
    });

  async function assignProject(s: Student) {
    await auth(http().put(`/api/guidance/mentor/enrollments/${s.enrollmentId}/project`), mentor.token)
      .send({
        title: 'نظام حجز مواعيد عيادة',
        brief: 'عيادة صغيرة تحتاج حجز مواعيد بلا تعارض، مع إلغاء وإعادة جدولة وسجل للتغييرات.',
        deliverables: 'مستودع بالكود والاختبارات، وREADME يشرح التشغيل والقرارات.',
        rubricId,
        evidenceTypes: ['GIT_COMMIT'],
      })
      .expect(200);
  }

  /** مشروع بلا دفاع مجتاز: إسناد ثم تسليم ثم قبول. */
  async function passProject(s: Student) {
    await assignProject(s);
    await projectReview(await projectSubmit(s), 'PASSED', 3).expect(200);
  }

  const assess = (s: Student, body: object = ASSESSMENT, token = mentor.token) =>
    auth(http().post(`/api/guidance/mentor/enrollments/${s.enrollmentId}/final-assessment`), token).send(body);
  const report = async (s: Student, token = s.token) =>
    unwrap<Report>((await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/report`), token).expect(200)).body);
  const met = (r: Report) => Object.fromEntries(r.checks.map((c) => [c.key, c.met]));

  /** طالب استوفى كل شروطه وصدرت شهادته. */
  async function graduate(name: string, packageId = packages.pro) {
    const s = await activeStudent(name, packageId);
    await passMilestone(s);
    await passProject(s);
    await assess(s).expect(201);
    return { s, certificate: (await report(s)).certificate! };
  }

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    stubStreamPay('sp_gc');
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);
    admin = (await accountAs(http, prisma, codes, 'ADMIN', 'gc-admin@ops.test')).token;
    await setGuidanceEnabled(http, admin, true);
    ({ trackId, versionId } = await publishTrack(http, admin, 'gc-backend', ['gc-http', 'gc-sql']));
    milestoneId = (await prisma.guidanceMilestone.findFirstOrThrow({ where: { versionId } })).id;
    const rubric = await prisma.guidanceRubric.findFirstOrThrow({ where: { versionId }, include: { criteria: true } });
    rubricId = rubric.id;
    criterionId = rubric.criteria[0]!.id;
    packages = {
      basic: await publishPackage(http, admin, 'gc-basic', 'BASIC', 2, 199, [{ key: CYCLES, value: 1 }]),
      pro: await publishPackage(http, admin, 'gc-pro', 'PRO', 4, 349, [{ key: CYCLES, value: 2 }]),
      // Full Ultimate cannot be sold now. Its old contracts must still graduate under their sold terms.
      ultimate: await historicalUltimatePackage(prisma,
        (await prisma.user.findUniqueOrThrow({ where: { email: 'gc-admin@ops.test' }, select: { id: true } })).id,
        'gc-ultimate', 5, 899, [
        { key: CYCLES, value: 3 },
        { key: 'project.defense', value: 1 },
      ]),
    };
    const m = await seededAccount(app, prisma, 'gc-mentor@ops.test', 'MENTOR', 'خالد مرشد التخرج');
    const res = await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({ userId: m.id, families: ['PROGRAMMING'], trackIds: [trackId], maxActive: 30, eligibility: verifiedMentorEligibility([trackId]) })
      .expect(201);
    mentor = { ...m, guidanceId: unwrap<{ id: string }>(res.body).id };
    other = await seededAccount(app, prisma, 'gc-other@ops.test', 'MENTOR', 'مرشد آخر');
  }, 300_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  it('لا شهادة قبل الشروط كلها: المراحل والمشروع وحسم الاعتراض، ثم التقييم الختامي يصدرها', async () => {
    const s = await activeStudent('journey');
    let r = await report(s);
    expect(met(r)).toEqual({ milestones: false, project: false, appeals: true, assessment: false });
    // بلا تقييم سابق ولا دليل: «غير مقاس» لا صفر.
    expect(r.skills.every((k) => k.before === null && k.after === null)).toBe(true);
    expect(r.certificate).toBeNull();
    const early = await assess(s).expect(422);
    expect(JSON.stringify(early.body)).toContain('اجتياز المراحل الإلزامية');
    expect(JSON.stringify(early.body)).toContain('اجتياز المشروع النهائي');

    await passMilestone(s);
    r = await report(s);
    expect(met(r)).toMatchObject({ milestones: true, project: false });
    expect(r.outputs.map((o) => o.title)).toEqual(['المرحلة الأولى']);
    expect(r.skills.map((k) => [k.after, k.evidence])).toEqual([
      [3, ['المرحلة الأولى']],
      [3, ['المرحلة الأولى']],
    ]);

    // اعتراض مفتوح على مراجعة المشروع يمنع الشهادة حتى يُحسم.
    await assignProject(s);
    const first = await projectSubmit(s);
    await projectReview(first, 'CHANGES_REQUESTED', 1).expect(200);
    const view = unwrap<{ project: { submissions: { review: { id: string } }[] } }>(
      (await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/project`), s.token).expect(200)).body,
    );
    const appealId = unwrap<{ appealId: string }>(
      (
        await auth(http().post(`/api/guidance/reviews/${view.project.submissions[0]!.review.id}/appeal`), s.token)
          .send({ reason: 'القيد الفريد موجود في الهجرة الثانية واختباره في tests/booking.spec.ts' })
          .expect(201)
      ).body,
    ).appealId;
    expect(met(await report(s))).toMatchObject({ project: false, appeals: false });
    await auth(http().post(`/api/guidance/admin/appeals/${appealId}/resolve`), admin)
      .send({ decision: 'OVERTURNED', resolution: 'راجعنا المستودع عند الـcommit المسلَّم: القيد والاختبار موجودان' })
      .expect(200);
    expect(met(await report(s))).toEqual({ milestones: true, project: true, appeals: true, assessment: false });
    expect(await prisma.guidanceCertificate.count({ where: { enrollmentId: s.enrollmentId } })).toBe(0);

    // التقييم الختامي: المرشد المعيَّن وحده، وبأسئلة التحقق حين لا دفاع.
    await assess(s, ASSESSMENT, other.token).expect(404);
    await assess(s, ASSESSMENT, admin).expect(403);
    await assess(s, { ...ASSESSMENT, summary: 'قصير' }).expect(400);
    const noVerification = await assess(s, { summary: ASSESSMENT.summary, developmentPoints: ASSESSMENT.developmentPoints }).expect(422);
    expect(JSON.stringify(noVerification.body)).toContain('أسئلة التحقق');
    const issued = unwrap<{ certificate: { number: string; verifyCode: string } }>((await assess(s).expect(201)).body).certificate;
    expect(issued.number).toMatch(/^EG-\d{4}-\d{6}$/);
    expect(issued.verifyCode).toMatch(/^[A-HJKMNP-Z2-9]{16}$/);
    await assess(s).expect(409);

    r = await report(s);
    expect(r.status).toBe('COMPLETED');
    expect(r.checks.every((c) => c.met)).toBe(true);
    expect(r.certificate).toMatchObject({ number: issued.number, title: 'شهادة إتمام ETRA Guidance', holderName: 'طالب journey العتيبي', revokedAt: null });
    // Pro: تفصيل الـRubric والمشروع، بلا قسم الاستعداد المهني. والطالب يرى الاسم الأول لمرشده.
    expect(r.sections).toEqual({ rubricDetail: true, career: false });
    expect(r.rubric).toEqual([expect.objectContaining({ title: 'المرحلة الأولى', scorePercent: 100 })]);
    expect(r.assessment).toMatchObject({ assessor: 'خالد', readiness: null, recommendation: null });
    expect(r.project).toMatchObject({ status: 'PASSED', defenseNotes: null });

    const intruder = await seededAccount(app, prisma, 'gc-intruder@gc.test', 'STUDENT');
    await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/report`), intruder.token).expect(404);
    await auth(http().get(`/api/guidance/mentor/enrollments/${s.enrollmentId}/report`), other.token).expect(404);
    const staff = unwrap<Report>((await auth(http().get(`/api/guidance/mentor/enrollments/${s.enrollmentId}/report`), admin).expect(200)).body);
    expect(staff.assessment!.assessor).toBe('خالد مرشد التخرج');
    expect(await prisma.notification.count({ where: { userId: s.id, title: { startsWith: 'مبروك! صدرت' } } })).toBe(1);
    expect(await prisma.guidanceAudit.count({ where: { entityId: s.enrollmentId, action: 'enrollment.complete' } })).toBe(1);
  });

  it('الشهادة: تحقق عام ببيانات محدودة، وهويتها ثابتة في القاعدة، والإلغاء وسمٌ لا حذف', async () => {
    const { s, certificate } = await graduate('verify');
    const verify = (code: string) => http().get(`/api/guidance/certificates/verify/${code}`);
    // بلا حساب، وبحروف صغيرة أيضاً.
    const found = unwrap<Record<string, unknown>>((await verify(certificate.verifyCode.toLowerCase()).expect(200)).body);
    expect(found).toEqual({
      valid: true,
      revoked: false,
      title: 'شهادة إتمام ETRA Guidance',
      number: certificate.number,
      holderName: 'طالب verify العتيبي',
      trackTitle: 'مسار gc-backend',
      issuedAt: expect.any(String),
    });
    expect(JSON.stringify(found)).not.toContain('@');
    await verify('ZZZZZZZZZZZZZZZZ').expect(404);
    await verify('not-a-code').expect(404);
    await verify(certificate.number).expect(404);

    // معرّفات تاريخية لا تُحرَّر: المُشغّل يمنع التعديل والحذف في القاعدة نفسها.
    await expect(prisma.guidanceCertificate.update({ where: { id: certificate.id }, data: { number: 'EG-2000-000001' } })).rejects.toThrow(/immutable/);
    await expect(prisma.guidanceCertificate.update({ where: { id: certificate.id }, data: { holderName: 'غيره' } })).rejects.toThrow(/immutable/);
    await expect(prisma.guidanceCertificate.delete({ where: { id: certificate.id } })).rejects.toThrow(/never deleted/);

    // الأرقام من تسلسل: شهادة تالية برقم أكبر.
    const next = await graduate('verify-next');
    expect(next.certificate.number > certificate.number).toBe(true);
    expect(next.certificate.verifyCode).not.toBe(certificate.verifyCode);

    const list = unwrap<{ id: string; number: string }[]>((await auth(http().get('/api/guidance/admin/certificates'), admin).expect(200)).body);
    expect(list.map((c) => c.number)).toEqual(expect.arrayContaining([certificate.number, next.certificate.number]));
    await auth(http().get('/api/guidance/admin/certificates'), mentor.token).expect(403);
    const revoke = (token: string, body: object = { reason: 'ثبت أن الدليل المسلَّم منقول' }) =>
      auth(http().post(`/api/guidance/admin/certificates/${certificate.id}/revoke`), token).send(body);
    await revoke(mentor.token).expect(403);
    await revoke(admin, { reason: 'قصير' }).expect(400);
    await revoke(admin).expect(200);
    await revoke(admin).expect(409);
    // الملغاة تُعرض ملغاة لا «غير موجودة»، ورقمها ورمزها باقيان.
    expect(unwrap<{ valid: boolean; revoked: boolean; number: string }>((await verify(certificate.verifyCode).expect(200)).body)).toMatchObject({
      valid: false,
      revoked: true,
      number: certificate.number,
    });
    expect((await report(s)).certificate!.revokedAt).not.toBeNull();
    expect(await prisma.notification.count({ where: { userId: s.id, title: `أُلغيت شهادتك رقم ${certificate.number}` } })).toBe(1);
  });

  it('عمق التقرير والشهادة بحسب الباقة: Basic «Sprint» وتقرير أساسي، وUltimate بالاستعداد المهني والدفاع', async () => {
    const basic = await graduate('basic', packages.basic);
    expect(basic.certificate.title).toBe('شهادة إتمام Sprint');
    const basicReport = await report(basic.s);
    expect(basicReport.sections).toEqual({ rubricDetail: false, career: false });
    expect(basicReport.rubric).toBeNull();
    expect(basicReport.project).toMatchObject({ status: 'PASSED', review: null });
    expect(basicReport.outputs).toHaveLength(1);

    const u = await activeStudent('ultimate', packages.ultimate);
    await passMilestone(u);
    await assignProject(u);
    await projectReview(await projectSubmit(u, 'design'), 'PASSED', null).expect(200);
    await projectReview(await projectSubmit(u), 'PASSED', 3).expect(200);
    // قُبل التنفيذ وبقي الدفاع: المشروع لم يُجتَز بعد.
    expect(met(await report(u))).toMatchObject({ project: false });
    await assess(u, { ...ASSESSMENT, readiness: 'جاهز لدور مطوّر Backend مبتدئ بإشراف خفيف.', recommendation: 'ابدأ بمشروع مفتوح المصدر في مجال الحجز.' }).expect(422);

    const sessionId = await completeSession(u);
    await prisma.guidanceSession.update({ where: { id: sessionId }, data: { startAt: new Date(), endAt: new Date(Date.now() + 30 * 60_000) } });
    const project = await prisma.guidanceProject.findUniqueOrThrow({ where: { enrollmentId: u.enrollmentId } });
    await auth(http().post(`/api/guidance/mentor/projects/${project.id}/defense`), mentor.token)
      .send({ sessionId, outcome: 'PASSED', notes: 'شرح سبب اختيار القيد الفريد وما يتغيّر عند زيادة الحمل' })
      .expect(200);

    const noCareer = await assess(u, { summary: ASSESSMENT.summary, developmentPoints: ASSESSMENT.developmentPoints }).expect(422);
    expect(JSON.stringify(noCareer.body)).toContain('الاستعداد المهني');
    // الدفاع يُغني عن أسئلة التحقق.
    await assess(u, {
      summary: ASSESSMENT.summary,
      developmentPoints: ASSESSMENT.developmentPoints,
      readiness: 'جاهز لدور مطوّر Backend مبتدئ بإشراف خفيف.',
      recommendation: 'ابدأ بمشروع مفتوح المصدر في مجال الحجز.',
    }).expect(201);
    const r = await report(u);
    expect(r.sections).toEqual({ rubricDetail: true, career: true });
    expect(r.certificate!.title).toBe('شهادة إتمام ETRA Guidance');
    expect(r.project).toMatchObject({ defenseNotes: expect.stringContaining('القيد الفريد'), review: expect.objectContaining({ scorePercent: 75 }) });
    expect(r.assessment).toMatchObject({ readiness: expect.stringContaining('جاهز'), recommendation: expect.stringContaining('مفتوح المصدر'), verification: null });
  });

  it('التزامن والحدود: تقييمان متزامنان ⇒ شهادة واحدة، وانتهاء المدة لا يمنح شهادة ولا يحرم من أتمّ', async () => {
    const s = await activeStudent('race');
    await passMilestone(s);
    await passProject(s);
    const results = await Promise.all([assess(s), assess(s)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.guidanceCertificate.count({ where: { enrollmentId: s.enrollmentId } })).toBe(1);
    expect(await prisma.guidanceFinalAssessment.count({ where: { enrollmentId: s.enrollmentId } })).toBe(1);

    // انتهت المدة بلا استيفاء الشروط: تقرير تقدّم بلا شهادة.
    const unfinished = await activeStudent('expired-unfinished');
    await passMilestone(unfinished);
    await prisma.guidanceEnrollment.update({ where: { id: unfinished.enrollmentId }, data: { status: 'EXPIRED', endsAt: new Date(Date.now() - HOUR) } });
    await assess(unfinished).expect(422);
    const progress = await report(unfinished);
    expect(progress.certificate).toBeNull();
    expect(progress.checks.find((c) => c.key === 'project')).toMatchObject({ met: false, hint: expect.any(String) });
    expect(progress.outputs).toHaveLength(1);

    // أتمّ شروطه داخل مدته وتأخّر التقييم الختامي إلى ما بعدها: لا يُحرم.
    const late = await activeStudent('expired-done');
    await passMilestone(late);
    await passProject(late);
    await prisma.guidanceEnrollment.update({ where: { id: late.enrollmentId }, data: { status: 'EXPIRED', endsAt: new Date(Date.now() - HOUR) } });
    await assess(late).expect(201);

    // اشتراك ملغى لا يتخرّج.
    const cancelled = await activeStudent('cancelled');
    await passMilestone(cancelled);
    await passProject(cancelled);
    await prisma.guidanceEnrollment.update({ where: { id: cancelled.enrollmentId }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: 'اختبار' } });
    await assess(cancelled).expect(409);

    const code = (await report(s)).certificate!.verifyCode;
    await setGuidanceEnabled(http, admin, false);
    try {
      await http().get(`/api/guidance/certificates/verify/${code}`).expect(404);
      await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/report`), s.token).expect(404);
      await auth(http().get('/api/guidance/admin/certificates'), admin).expect(404);
    } finally {
      await setGuidanceEnabled(http, admin, true);
    }
  });
});
