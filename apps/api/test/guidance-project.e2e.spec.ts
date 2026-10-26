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
 * المشروع النهائي والدفاع على قاعدة وتطبيق حقيقيين (§20، ملحق ب).
 *
 * ما لا تثبته الوحدة: أن إعادة التسليم تُخصم من دفتر الباقة في معاملة التسليم نفسها
 * (ولا تتجاوز الرصيد بطلبات متزامنة)، وأن بوابة التصميم تسبق التنفيذ في الباقة التي
 * تشمل الدفاع، وأن الدفاع يُسجَّل في جلسة مكتملة من جلسات الباقة، وأن قبول الاعتراض
 * يقبل التنفيذ بلا دورة.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;
const HOUR = 3_600_000;
const CYCLES = 'project.resubmission_cycles';

type Student = { token: string; id: string; enrollmentId: string };
type View = {
  cycles: { granted: number; available: number } | null;
  project: {
    id: string;
    title: string;
    status: string;
    requiresDesign: boolean;
    requiresDefense: boolean;
    passedAt: string | null;
    acceptedAt: string | null;
    defense: { notes: string } | null;
    submissions: { id: string; kind: string; attempt: number; review: { id: string; decision: string; internalNotes?: string } | null }[];
  } | null;
  actions: { canSubmitDesign: boolean; canSubmitBuild: boolean; nextUsesCycle: boolean; noCycles: boolean; appealOpen: boolean; canAppeal: boolean };
};

describeE2E('المشروع النهائي والدفاع (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin = '';
  let trackId = '';
  let versionId = '';
  let rubricId = '';
  let criterionId = '';
  let foreignRubricId = '';
  let proPackage = '';
  let ultimatePackage = '';
  let mentor = { token: '', id: '', guidanceId: '' };
  let other = { token: '', id: '' };
  let nextHour = 60;

  const evidence = [{ type: 'GIT_COMMIT', url: 'https://github.com/student/final', commitSha: 'a1b2c3d4e5f6' }];
  const FEEDBACK = 'الحجز المتزامن غير محميّ: أضف القيد الفريد واختباره ثم أعد التسليم';

  /** جلسة باقة مكتملة عبر الـAPI نفسه — الأولى تشخيص وما بعدها متابعة. */
  async function completeSession(s: Student) {
    const start = new Date(Date.now() + nextHour++ * HOUR);
    start.setUTCMinutes(0, 0, 0);
    await auth(http().post('/api/guidance/mentor/slots'), mentor.token)
      .send({ startsAt: [start.toISOString()], minutes: 30, meetingUrl: 'https://meet.test/p' })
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

  async function assignedStudent(name: string, packageId: string): Promise<Student> {
    const account = await seededAccount(app, prisma, `${name}@gpr.test`, 'STUDENT', `طالب ${name}`);
    const e = packageId === ultimatePackage
      ? await historicalUltimateEnrollment(prisma, account.id, packageId, trackId)
      : await paidEnrollment(http, prisma, account.token, packageId, trackId);
    await auth(http().post(`/api/guidance/admin/enrollments/${e.enrollmentId}/assign`), admin)
      .send({ mentorId: mentor.guidanceId, replaceMentorId: null, reason: 'مؤهَّل للمسار وسعته تسمح', requirements: MENTOR_REQUIREMENTS })
      .expect(200);
    return { ...account, ...e };
  }

  /** البيع الحالي عبر HTTP؛ Ultimate عقد سابق ثابت، ثم الرحلة كلها عبر HTTP. */
  async function activeStudent(name: string, packageId = proPackage): Promise<Student> {
    const s = await assignedStudent(name, packageId);
    await completeSession(s);
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/baseline`), s.token).send({ evidence }).expect(201);
    const baseline = await prisma.guidanceSubmission.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId, kind: 'BASELINE' } });
    await auth(http().post(`/api/guidance/mentor/submissions/${baseline.id}/baseline-review`), mentor.token)
      .send({ startLevelKey: 'L1', scores: [{ criterionId, level: 3 }], feedback: 'بداية جيدة في بناء الواجهة، والاختبارات تحتاج عملاً' })
      .expect(200);
    const planId = unwrap<{ planId: string }>(
      (await auth(http().post(`/api/guidance/mentor/enrollments/${s.enrollmentId}/plans`), mentor.token).send({}).expect(201)).body,
    ).planId;
    const milestone = await prisma.guidanceMilestone.findFirstOrThrow({ where: { versionId } });
    await auth(http().put(`/api/guidance/mentor/plans/${planId}`), mentor.token)
      .send({ expectedRevision: 0, items: [{ milestoneId: milestone.id, targetWeek: 1 }], summary: 'نبني الأساس بمخرج قابل للتقييم ثم المشروع النهائي' })
      .expect(200);
    await auth(http().post(`/api/guidance/mentor/plans/${planId}/propose`), mentor.token).send({ expectedRevision: 1 }).expect(200);
    await auth(http().post(`/api/guidance/plans/${planId}/approve`), s.token).send({ expectedRevision: 2 }).expect(200);
    return s;
  }

  const brief = (overrides: object = {}) => ({
    title: 'نظام حجز مواعيد عيادة',
    brief: 'عيادة صغيرة تحتاج حجز مواعيد بلا تعارض، مع إلغاء وإعادة جدولة وسجل للتغييرات.',
    deliverables: 'مستودع بالكود والاختبارات، وREADME يشرح التشغيل والقرارات.',
    rubricId,
    evidenceTypes: ['GIT_COMMIT'],
    ...overrides,
  });
  const assign = (s: Student, body: object = brief(), token = mentor.token) =>
    auth(http().put(`/api/guidance/mentor/enrollments/${s.enrollmentId}/project`), token).send(body);
  const view = async (s: Student) =>
    unwrap<View>((await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/project`), s.token).expect(200)).body);
  const submit = (s: Student, stage: 'design' | 'submissions' = 'submissions', body: unknown = { evidence }, token = s.token) =>
    auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/project/${stage}`), token).send(body as object);
  const submitted = async (s: Student, stage: 'design' | 'submissions' = 'submissions') =>
    unwrap<{ submissionId: string; usedCycle: boolean }>((await submit(s, stage).expect(201)).body);
  /** مراجعة بدرجة المعيار الوحيد (حرج، وزنه ١٠٠): ٣ ⇒ ٧٥٪، ٢ ⇒ ٥٠٪ دون الحدّ، ١ ⇒ الحرج ساقط. */
  const review = (submissionId: string, decision: 'PASSED' | 'CHANGES_REQUESTED', level: number | null, token = mentor.token, extra: object = {}) =>
    auth(http().post(`/api/guidance/mentor/project-submissions/${submissionId}/review`), token).send({
      decision,
      scores: level === null ? [] : [{ criterionId, level }],
      feedback: FEEDBACK,
      ...extra,
    });
  const balance = (s: Student) => prisma.guidanceEntitlementBalance.findFirst({ where: { enrollmentId: s.enrollmentId, key: CYCLES } });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    stubStreamPay('sp_gpr');
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);
    admin = (await accountAs(http, prisma, codes, 'ADMIN', 'gpr-admin@ops.test')).token;
    await setGuidanceEnabled(http, admin, true);
    ({ trackId, versionId } = await publishTrack(http, admin, 'gpr-backend', ['gpr-http', 'gpr-sql']));
    const rubric = await prisma.guidanceRubric.findFirstOrThrow({ where: { versionId }, include: { criteria: true } });
    rubricId = rubric.id;
    criterionId = rubric.criteria[0]!.id;
    const foreign = await publishTrack(http, admin, 'gpr-data', ['gpr-pandas', 'gpr-stats']);
    foreignRubricId = (await prisma.guidanceRubric.findFirstOrThrow({ where: { versionId: foreign.versionId } })).id;
    proPackage = await publishPackage(http, admin, 'gpr-pro', 'PRO', 4, 349, [{ key: CYCLES, value: 1 }]);
    // A retired sold version proves preservation of prior rights without reopening new Ultimate sales.
    ultimatePackage = await historicalUltimatePackage(prisma,
      (await prisma.user.findUniqueOrThrow({ where: { email: 'gpr-admin@ops.test' }, select: { id: true } })).id,
      'gpr-ultimate', 5, 899, [
      { key: CYCLES, value: 3 },
      { key: 'project.defense', value: 1 },
    ]);
    const m = await seededAccount(app, prisma, 'gpr-mentor@ops.test', 'MENTOR', 'مرشد المشروع');
    const res = await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({ userId: m.id, families: ['PROGRAMMING'], trackIds: [trackId], maxActive: 30, eligibility: verifiedMentorEligibility([trackId]) })
      .expect(201);
    mentor = { ...m, guidanceId: unwrap<{ id: string }>(res.body).id };
    other = await seededAccount(app, prisma, 'gpr-other@ops.test', 'MENTOR', 'مرشد آخر');
  }, 300_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  it('الإسناد: المرشد المعيَّن وRubric من إصدار مسار الطالب، والوصف يُقفل بأول تسليم', async () => {
    const waiting = await assignedStudent('waiting', proPackage);
    // قبل اعتماد الخطة لا مشروع.
    await assign(waiting).expect(409);

    const s = await activeStudent('assign');
    let v = await view(s);
    expect(v.project).toBeNull();
    expect(v.actions).toMatchObject({ canSubmitBuild: false, canSubmitDesign: false });
    await submit(s).expect(409);

    await assign(s, brief(), other.token).expect(404);
    await assign(s, brief(), admin).expect(403);
    await assign(s, brief({ rubricId: foreignRubricId })).expect(400);
    await assign(s, brief({ brief: 'قصير' })).expect(400);
    expect(unwrap<{ created: boolean }>((await assign(s).expect(200)).body).created).toBe(true);
    // تعديل قبل أي تسليم: مسموح وبلا إشعار ثانٍ.
    expect(unwrap<{ created: boolean }>((await assign(s, brief({ title: 'نظام حجز عيادة الأسنان' })).expect(200)).body).created).toBe(false);
    expect(await prisma.notification.count({ where: { userId: s.id, title: 'أُسند إليك مشروعك النهائي' } })).toBe(1);

    v = await view(s);
    expect(v.project).toMatchObject({ title: 'نظام حجز عيادة الأسنان', status: 'ASSIGNED', requiresDesign: false, requiresDefense: false });
    expect(v.actions).toMatchObject({ canSubmitBuild: true, canSubmitDesign: false, nextUsesCycle: false });

    // طالب آخر ومرشد غير معيَّن: لا يُكشف وجود المشروع. والأدمن يقرأ.
    const intruder = await seededAccount(app, prisma, 'gpr-intruder@gpr.test', 'STUDENT');
    await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/project`), intruder.token).expect(404);
    await submit(s, 'submissions', { evidence }, intruder.token).expect(404);
    await auth(http().get(`/api/guidance/mentor/enrollments/${s.enrollmentId}/project`), other.token).expect(404);
    const adminView = unwrap<{ rubrics: { id: string }[]; canAssign: boolean; gates: { requiresDefense: boolean } }>(
      (await auth(http().get(`/api/guidance/mentor/enrollments/${s.enrollmentId}/project`), admin).expect(200)).body,
    );
    expect(adminView.rubrics.map((r) => r.id)).toEqual([rubricId]);
    expect(adminView).toMatchObject({ canAssign: true, gates: { requiresDefense: false } });

    await submit(s).expect(201);
    await assign(s, brief({ title: 'تغيير بعد التسليم' })).expect(409);
  });

  it('بلا دفاع: التسليم الأول بلا مقابل، وكل إعادة من رصيد الباقة، والحرج وحدّ النجاح يقيّدان القبول', async () => {
    const s = await activeStudent('pro');
    await assign(s).expect(200);
    await submit(s, 'design').expect(409);
    await submit(s, 'submissions', { evidence: [{ type: 'DEMO_LINK', url: 'https://example.com/demo' }] }).expect(422);
    await submit(s, 'submissions', { evidence: [{ type: 'GIT_COMMIT', url: 'http://github.com/x/y', commitSha: 'a1b2c3d4e5f6' }] }).expect(400);
    const first = await submitted(s);
    expect(first.usedCycle).toBe(false);
    await submit(s).expect(409);
    expect((await balance(s))!.consumed).toBe(0);

    await review(first.submissionId, 'PASSED', 3, other.token).expect(404);
    await review(first.submissionId, 'PASSED', 3, admin).expect(403);
    await review(first.submissionId, 'PASSED', null).expect(400);
    const critical = await review(first.submissionId, 'PASSED', 1).expect(422);
    expect(JSON.stringify(critical.body)).toContain('حرج');
    await review(first.submissionId, 'PASSED', 2).expect(422);
    expect(await prisma.guidanceReview.count({ where: { submissionId: first.submissionId } })).toBe(0);
    await review(first.submissionId, 'CHANGES_REQUESTED', 1, mentor.token, { internalNotes: 'ملاحظة داخلية سرّية' }).expect(200);
    await review(first.submissionId, 'PASSED', 3).expect(409);

    let v = await view(s);
    expect(v.project!.status).toBe('CHANGES_REQUESTED');
    expect(JSON.stringify(v)).not.toContain('سرّية');
    expect(v.actions).toMatchObject({ canSubmitBuild: true, nextUsesCycle: true, noCycles: false, canAppeal: true });
    expect(v.cycles).toEqual({ granted: 1, available: 1 });

    // إعادة التسليم تستهلك الدورة الوحيدة — بقيدَي حجز واستهلاك في الدفتر.
    const second = await submitted(s);
    expect(second.usedCycle).toBe(true);
    expect(await balance(s)).toMatchObject({ granted: 1, reserved: 0, consumed: 1 });
    expect((await prisma.guidanceCreditLedger.findMany({ where: { enrollmentId: s.enrollmentId, key: CYCLES }, orderBy: { createdAt: 'asc' } })).map((l) => l.type)).toEqual([
      'GRANT',
      'RESERVE',
      'CONSUME',
    ]);
    await review(second.submissionId, 'CHANGES_REQUESTED', 2).expect(200);

    // بلا رصيد: لا تسليم ثالثاً حتى يمنح الأدمن دورة بسبب موثَّق.
    await submit(s).expect(409);
    v = await view(s);
    expect(v.actions).toMatchObject({ canSubmitBuild: false, noCycles: true });
    const grant = (token: string, body: object = { reason: 'تأخّر المراجعة الأولى أسبوعاً فضاعت دورة' }) =>
      auth(http().post(`/api/guidance/admin/projects/${v.project!.id}/grant-cycle`), token).send(body);
    await grant(mentor.token).expect(403);
    await grant(admin, { reason: 'قصير' }).expect(400);
    await grant(admin).expect(200);
    expect(await prisma.guidanceAudit.count({ where: { entityId: v.project!.id, action: 'project.cycle.grant' } })).toBe(1);

    const third = await submitted(s);
    expect(third.usedCycle).toBe(true);
    expect(unwrap<{ status: string }>((await review(third.submissionId, 'PASSED', 3).expect(200)).body).status).toBe('PASSED');
    v = await view(s);
    expect(v.project).toMatchObject({ status: 'PASSED', defense: null });
    expect(v.project!.passedAt).not.toBeNull();
    expect(v.project!.submissions.map((x) => [x.attempt, x.review?.decision])).toEqual([
      [3, 'PASSED'],
      [2, 'CHANGES_REQUESTED'],
      [1, 'CHANGES_REQUESTED'],
    ]);
    await submit(s).expect(409);
    await grant(admin).expect(409);
    // مشروع بلا دفاع لا يُسجَّل له دفاع.
    const sessionId = await completeSession(s);
    await auth(http().post(`/api/guidance/mentor/projects/${v.project!.id}/defense`), mentor.token)
      .send({ sessionId, outcome: 'PASSED', notes: 'ناقشنا سبب اختيار القيد الفريد ونقاط الفشل' })
      .expect(409);
    expect(await prisma.notification.count({ where: { userId: s.id, title: { startsWith: 'اجتزت مشروعك النهائي' } } })).toBe(1);
  });

  it('مع الدفاع: بوابة التصميم تسبق التنفيذ، والدفاع في جلسة مكتملة بعد التسليم', async () => {
    const s = await activeStudent('ultimate', ultimatePackage);
    await assign(s).expect(200);
    let v = await view(s);
    expect(v.project).toMatchObject({ requiresDesign: true, requiresDefense: true });
    expect(v.actions).toMatchObject({ canSubmitDesign: true, canSubmitBuild: false });
    await submit(s).expect(409);

    const design = await submitted(s, 'design');
    await submit(s, 'design').expect(409);
    await submit(s).expect(409);
    // بوابة التصميم قرار وملاحظة — لا درجات.
    await review(design.submissionId, 'CHANGES_REQUESTED', 3).expect(400);
    expect(unwrap<{ status: string }>((await review(design.submissionId, 'CHANGES_REQUESTED', null).expect(200)).body).status).toBe('DESIGN_CHANGES');
    const design2 = await submitted(s, 'design');
    // إعادة التصميم لا تستهلك دورة.
    expect((await balance(s))!.consumed).toBe(0);
    expect(unwrap<{ status: string }>((await review(design2.submissionId, 'PASSED', null).expect(200)).body).status).toBe('BUILDING');
    await submit(s, 'design').expect(409);

    // جلسة متابعة اكتملت قبل تسليم التنفيذ: لا تصلح للدفاع.
    const early = await completeSession(s);
    const build = await submitted(s);
    expect(build.usedCycle).toBe(false);
    expect(unwrap<{ status: string }>((await review(build.submissionId, 'PASSED', 3).expect(200)).body).status).toBe('DEFENSE');
    v = await view(s);
    expect(v.project!.acceptedAt).not.toBeNull();
    expect(v.project!.passedAt).toBeNull();
    await submit(s).expect(409);

    const defense = (body: object, token = mentor.token) =>
      auth(http().post(`/api/guidance/mentor/projects/${v.project!.id}/defense`), token).send({
        outcome: 'PASSED',
        notes: 'شرح سبب اختيار القيد الفريد على القفل، وما يتغيّر عند زيادة الحمل',
        ...body,
      });
    const diagnosis = await prisma.guidanceSession.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId, purpose: 'DIAGNOSIS' } });
    await defense({ sessionId: diagnosis.id }).expect(422);
    await defense({ sessionId: early }).expect(422);
    await defense({ sessionId: '00000000-0000-4000-8000-000000000000' }).expect(422);
    // جلسة الدفاع الفعلية بعد التسليم (الاختبار يكمل الجلسة بوقت ماضٍ ثم يضعها بعد التسليم).
    const sessionId = await completeSession(s);
    await prisma.guidanceSession.update({ where: { id: sessionId }, data: { startAt: new Date(), endAt: new Date(Date.now() + 30 * 60_000) } });
    await defense({ sessionId }, other.token).expect(404);
    await defense({ sessionId }, admin).expect(403);
    await defense({ sessionId, notes: 'قصير' }).expect(400);
    expect(unwrap<{ passed: boolean }>((await defense({ sessionId, outcome: 'REPEAT' }).expect(200)).body).passed).toBe(false);
    expect((await view(s)).project).toMatchObject({ status: 'DEFENSE', defense: null });
    expect(unwrap<{ passed: boolean }>((await defense({ sessionId }).expect(200)).body).passed).toBe(true);
    await defense({ sessionId }).expect(409);

    v = await view(s);
    expect(v.project).toMatchObject({ status: 'PASSED', defense: { notes: expect.stringContaining('القيد الفريد') } });
    expect(await prisma.guidanceAudit.count({ where: { entityId: v.project!.id, action: { in: ['project.defense.repeat', 'project.defense.pass'] } } })).toBe(2);
    // الدفاع ضمن جلسات الباقة: لم يُخصم له رصيد غير رصيد الجلسات نفسها.
    expect((await balance(s))!.consumed).toBe(0);
  });

  it('الاعتراض على مراجعة المشروع يوقف إعادة التسليم، وقبوله يقبل التنفيذ بلا دورة', async () => {
    const s = await activeStudent('appeal');
    await assign(s).expect(200);
    const first = await submitted(s);
    await review(first.submissionId, 'CHANGES_REQUESTED', 1).expect(200);
    const reviewId = (await view(s)).project!.submissions[0]!.review!.id;
    const appeal = (id: string, token = s.token) =>
      auth(http().post(`/api/guidance/reviews/${id}/appeal`), token).send({ reason: 'القيد الفريد موجود في الهجرة الثانية واختباره في tests/booking.spec.ts' });
    const appealId = unwrap<{ appealId: string }>((await appeal(reviewId).expect(201)).body).appealId;
    await appeal(reviewId).expect(409);
    await submit(s).expect(409);
    expect((await view(s)).actions).toMatchObject({ appealOpen: true, canSubmitBuild: false, canAppeal: false });

    const open = unwrap<{ id: string; milestoneTitle: string }[]>((await auth(http().get('/api/guidance/admin/appeals?status=OPEN'), admin).expect(200)).body);
    expect(open.find((a) => a.id === appealId)?.milestoneTitle).toBe('نظام حجز مواعيد عيادة');
    await auth(http().post(`/api/guidance/admin/appeals/${appealId}/resolve`), admin)
      .send({ decision: 'OVERTURNED', resolution: 'راجعنا المستودع عند الـcommit المسلَّم: القيد والاختبار موجودان' })
      .expect(200);
    const v = await view(s);
    expect(v.project).toMatchObject({ status: 'PASSED' });
    expect(await balance(s)).toMatchObject({ granted: 1, consumed: 0 });

    // بوابة التصميم لا اعتراض عليها: إعادة تسليمها بلا مقابل.
    const u = await activeStudent('appeal-design', ultimatePackage);
    await assign(u).expect(200);
    const design = await submitted(u, 'design');
    await review(design.submissionId, 'CHANGES_REQUESTED', null).expect(200);
    const designReview = (await view(u)).project!.submissions[0]!.review!.id;
    await appeal(designReview, u.token).expect(404);
  });

  it('التزامن والحدود: إعادات متزامنة تستهلك دورة واحدة، ونهاية المدة توقف التسليم، والمفتاح المطفأ 404', async () => {
    const s = await activeStudent('race');
    await assign(s).expect(200);
    const first = await submitted(s);
    await review(first.submissionId, 'CHANGES_REQUESTED', 1).expect(200);

    const resubmits = await Promise.all([submit(s), submit(s), submit(s)]);
    expect(resubmits.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await balance(s)).toMatchObject({ granted: 1, reserved: 0, consumed: 1 });
    expect(await prisma.guidanceSubmission.count({ where: { enrollmentId: s.enrollmentId, kind: 'PROJECT' } })).toBe(2);
    const second = await prisma.guidanceSubmission.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId, kind: 'PROJECT', attempt: 2 } });

    const reviews = await Promise.all([review(second.id, 'CHANGES_REQUESTED', 2), review(second.id, 'CHANGES_REQUESTED', 2)]);
    expect(reviews.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.guidanceReview.count({ where: { submissionId: second.id } })).toBe(1);

    // AC-06: دليل تسليم المشروع ثابت في القاعدة نفسها.
    await expect(prisma.guidanceSubmission.update({ where: { id: second.id }, data: { projectId: null } })).rejects.toThrow();
    await expect(
      prisma.guidanceSubmission.update({ where: { id: second.id }, data: { evidence: [{ type: 'DEMO_LINK', url: 'https://evil.test' }] } }),
    ).rejects.toThrow(/immutable/);

    // AC-13: نهاية المدة توقف التسليم وتبقي المشروع مقروءاً.
    const fresh = await activeStudent('expired');
    await assign(fresh).expect(200);
    const dates = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: fresh.enrollmentId } });
    await prisma.guidanceEnrollment.update({ where: { id: fresh.enrollmentId }, data: { endsAt: new Date(Date.now() - HOUR) } });
    try {
      await submit(fresh).expect(409);
      expect((await view(fresh)).actions).toMatchObject({ canSubmitBuild: false });
    } finally {
      await prisma.guidanceEnrollment.update({ where: { id: fresh.enrollmentId }, data: { endsAt: dates.endsAt } });
    }
    await submit(fresh).expect(201);

    await setGuidanceEnabled(http, admin, false);
    try {
      await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/project`), s.token).expect(404);
      await auth(http().get(`/api/guidance/mentor/enrollments/${s.enrollmentId}/project`), mentor.token).expect(404);
      await assign(s).expect(404);
    } finally {
      await setGuidanceEnabled(http, admin, true);
    }
  });
});
