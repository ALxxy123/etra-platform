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
import { addBusinessMinutes } from '../src/modules/guidance/inquiries/business-hours';
import { GuidanceInquiryScheduler } from '../src/modules/guidance/inquiries/inquiries.scheduler';

/**
 * أسئلة الطالب لمرشده ومستوى الخدمة على قاعدة وتطبيق حقيقيين (§32).
 *
 * ما لا تثبته الوحدة: أن الباقة تحدّد من يسأل وعمّ يسأل، وأن حدّ الأسئلة المفتوحة لا
 * يُتجاوز بطلبات متزامنة، وأن العدّاد يتوقف ويُستأنف في القاعدة نفسها، وأن التصعيد
 * والتجاوز يُسجَّلان مرة واحدة لكل دورة — ولا شيء من ذلك يعمل والمفتاح مطفأ.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type Student = { token: string; id: string; enrollmentId: string };
type Sla = { hours: number; remainingMinutes: number | null; dueAt: string | null; overdue: boolean; firstResponseMinutes: number | null; escalated: boolean; breached: boolean };
type Summary = { id: string; subject: string; status: string; milestoneTitle: string | null; sla: Sla };
type Overview = {
  package: { included: boolean; slaHours: number | null; direct: boolean };
  milestones: { milestoneId: string; title: string }[];
  inquiries: Summary[];
  canAsk: boolean;
  openLimit: { open: number; max: number };
};
type Thread = Summary & { mentor: string | null; canMessage: boolean; messages: { kind: string; from: string; body: string }[] };

describeE2E('أسئلة الطالب لمرشده ومستوى الخدمة (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let scheduler: GuidanceInquiryScheduler;
  let admin = '';
  let adminId = '';
  let trackId = '';
  let versionId = '';
  let milestoneId = '';
  let criterionId = '';
  let packages = { basic: '', pro: '', bare: '' };
  let mentor = { token: '', id: '', guidanceId: '' };
  let other = { token: '', id: '' };
  let nextHour = 60;

  const evidence = [{ type: 'GIT_COMMIT', url: 'https://github.com/student/work', commitSha: 'a1b2c3d4e5f6' }];
  const QUESTION = { subject: 'خطأ ٤٠٩ عند الحجز المتزامن', body: 'أحصل على ٤٠٩ في الطلب الثاني مع أن الموعد مختلف — أين أبحث؟' };
  const REPLY = 'القيد الفريد على (الطبيب، الوقت) لا يشمل المدة: راجع الفهرس وأضف عمود النهاية.';

  async function assignedStudent(name: string, packageId: string): Promise<Student> {
    const account = await seededAccount(app, prisma, `${name}@gq.test`, 'STUDENT', `طالب ${name}`);
    const e = await paidEnrollment(http, prisma, account.token, packageId, trackId);
    await auth(http().post(`/api/guidance/admin/enrollments/${e.enrollmentId}/assign`), admin)
      .send({ mentorId: mentor.guidanceId, replaceMentorId: null, reason: 'مؤهَّل للمسار وسعته تسمح', requirements: MENTOR_REQUIREMENTS })
      .expect(200);
    return { ...account, ...e };
  }

  /** من الدفع إلى خطة معتمدة عبر الـAPI وحده. */
  async function activeStudent(name: string, packageId = packages.basic): Promise<Student> {
    const s = await assignedStudent(name, packageId);
    const start = new Date(Date.now() + nextHour++ * HOUR);
    start.setUTCMinutes(0, 0, 0);
    await auth(http().post('/api/guidance/mentor/slots'), mentor.token)
      .send({ startsAt: [start.toISOString()], minutes: 30, meetingUrl: 'https://meet.test/q' })
      .expect(201);
    const slot = await prisma.guidanceMentorSlot.findFirstOrThrow({ where: { mentorId: mentor.guidanceId, startAt: start } });
    const sessionId = unwrap<{ sessionId: string }>(
      (await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/sessions`), s.token).send({ slotId: slot.id, agenda: 'جلسة التشخيص لمراجعة التقرير' }).expect(201)).body,
    ).sessionId;
    const past = new Date(Date.now() - HOUR);
    await prisma.guidanceMentorSlot.update({ where: { id: slot.id }, data: { startAt: past, endAt: new Date(past.getTime() + 30 * 60_000) } });
    await prisma.guidanceSession.update({ where: { id: sessionId }, data: { startAt: past, endAt: new Date(past.getTime() + 30 * 60_000) } });
    await auth(http().post(`/api/guidance/mentor/sessions/${sessionId}/outcome`), mentor.token)
      .send({ outcome: 'COMPLETED', summary: 'راجعنا التقرير وحدّدنا التحدي الأساسي', nextSteps: 'سلّم التحدي الأساسي' })
      .expect(200);
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/baseline`), s.token).send({ evidence }).expect(201);
    const baseline = await prisma.guidanceSubmission.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId, kind: 'BASELINE' } });
    await auth(http().post(`/api/guidance/mentor/submissions/${baseline.id}/baseline-review`), mentor.token)
      .send({ startLevelKey: 'L1', scores: [{ criterionId, level: 3 }], feedback: 'بداية جيدة في بناء الواجهة، والاختبارات تحتاج عملاً' })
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

  const overview = async (s: Student, token = s.token) =>
    unwrap<Overview>((await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/inquiries`), token).expect(200)).body);
  const ask = (s: Student, body: object = { ...QUESTION, milestoneId }, token = s.token) =>
    auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/inquiries`), token).send(body);
  const asked = async (s: Student, body: object = { ...QUESTION, milestoneId }) =>
    unwrap<{ inquiryId: string }>((await ask(s, body).expect(201)).body).inquiryId;
  const thread = async (id: string, token: string) => unwrap<Thread>((await auth(http().get(`/api/guidance/inquiries/${id}`), token).expect(200)).body);
  const studentMessage = (id: string, token: string, body = 'الفهرس كما في الهجرة الثانية، وأرفقت مخرج الاختبار في الرابط') =>
    auth(http().post(`/api/guidance/inquiries/${id}/messages`), token).send({ body });
  const mentorAct = (id: string, action: 'reply' | 'request-info', token = mentor.token, body = REPLY) =>
    auth(http().post(`/api/guidance/mentor/inquiries/${id}/${action}`), token).send({ body });
  const row = (id: string) => prisma.guidanceInquiry.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    stubStreamPay('sp_gq');
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    scheduler = app.get(GuidanceInquiryScheduler);
    const codes = await captureOtpCodes(app);
    const adminAccount = await accountAs(http, prisma, codes, 'ADMIN', 'gq-admin@ops.test');
    admin = adminAccount.token;
    adminId = adminAccount.id;
    await setGuidanceEnabled(http, admin, true);
    ({ trackId, versionId } = await publishTrack(http, admin, 'gq-backend', ['gq-http', 'gq-sql']));
    milestoneId = (await prisma.guidanceMilestone.findFirstOrThrow({ where: { versionId } })).id;
    criterionId = (await prisma.guidanceRubricCriterion.findFirstOrThrow({ where: { rubric: { versionId } } })).id;
    packages = {
      basic: await publishPackage(http, admin, 'gq-basic', 'BASIC', 2, 199, [{ key: 'mentor.response_business_hours', value: 48 }]),
      // المراسلة المباشرة صارت ميزة مفعّلة تُنشر في الباقة (AC-16).
      pro: await publishPackage(http, admin, 'gq-pro', 'PRO', 4, 349, [
        { key: 'mentor.response_business_hours', value: 24 },
        { key: 'mentor.direct_messaging', value: 1 },
      ]),
      bare: await publishPackage(http, admin, 'gq-bare', 'BASIC', 2, 149),
    };
    const m = await seededAccount(app, prisma, 'gq-mentor@ops.test', 'MENTOR', 'خالد مرشد الأسئلة');
    const res = await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({ userId: m.id, families: ['PROGRAMMING'], trackIds: [trackId], maxActive: 30, eligibility: verifiedMentorEligibility([trackId]) })
      .expect(201);
    mentor = { ...m, guidanceId: unwrap<{ id: string }>(res.body).id };
    other = await seededAccount(app, prisma, 'gq-other@ops.test', 'MENTOR', 'مرشد آخر');
  }, 300_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  it('الباقة تحدّد من يسأل وعمّ: Basic عن مرحلة مفتوحة، Pro مباشرة، وبلا مهلة لا أسئلة — والحدّ لا يُتجاوز', async () => {
    const s = await activeStudent('basic');
    let o = await overview(s);
    expect(o).toMatchObject({ package: { included: true, slaHours: 48, direct: false }, canAsk: true, openLimit: { open: 0, max: 3 } });
    expect(o.milestones.map((m) => m.milestoneId)).toEqual([milestoneId]);

    await ask(s, QUESTION).expect(422);
    await ask(s, { ...QUESTION, milestoneId: '00000000-0000-4000-8000-000000000000' }).expect(422);
    await ask(s, { ...QUESTION, milestoneId, body: 'قصير' }).expect(400);
    const intruder = await seededAccount(app, prisma, 'gq-intruder@gq.test', 'STUDENT');
    await ask(s, { ...QUESTION, milestoneId }, intruder.token).expect(404);
    await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/inquiries`), intruder.token).expect(404);

    const first = await asked(s);
    expect(await row(first)).toMatchObject({ status: 'WAITING_MENTOR', slaMinutes: 48 * 60, cycleElapsedMinutes: 0 });
    await asked(s);
    await asked(s);
    // ثلاثة مفتوحة: الرابع مرفوض حتى يُغلق واحد.
    await ask(s).expect(409);
    o = await overview(s);
    expect(o).toMatchObject({ canAsk: false, openLimit: { open: 3, max: 3 } });
    await auth(http().post(`/api/guidance/inquiries/${first}/close`), s.token).expect(200);
    // مكان واحد وطلبان متزامنان: ينجح واحد.
    const race = await Promise.all([ask(s), ask(s)]);
    expect(race.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.guidanceInquiry.count({ where: { enrollmentId: s.enrollmentId, status: 'WAITING_MENTOR' } })).toBe(3);
    expect(await prisma.notification.count({ where: { userId: mentor.id, title: 'سؤال جديد من طالبك', data: { path: ['enrollmentId'], equals: s.enrollmentId } } })).toBe(4);

    // Pro: مراسلة مباشرة بلا مرحلة، وبمهلة أقصر.
    const pro = await activeStudent('pro', packages.pro);
    expect((await overview(pro)).package).toEqual({ included: true, slaHours: 24, direct: true });
    const direct = await asked(pro, QUESTION);
    expect(await row(direct)).toMatchObject({ slaMinutes: 24 * 60, milestoneId: null });

    // باقة بلا مهلة ردّ: لا أسئلة خارج الجلسات.
    const bare = await activeStudent('bare', packages.bare);
    expect(await overview(bare)).toMatchObject({ package: { included: false, slaHours: null }, canAsk: false });
    await ask(bare).expect(409);

    // قبل اعتماد الخطة لا أسئلة.
    const waiting = await assignedStudent('diagnosis', packages.basic);
    await ask(waiting).expect(409);
  });

  it('تقويم الإدارة وإجازاته يثبتان مع السؤال ولا تتغير مهلته بتحديث إعدادات المنصة', async () => {
    const calendar = { timeZone: 'Asia/Riyadh', days: [5, 6], startHour: 18, endHour: 22 };
    await auth(http().patch('/api/settings/admin'), admin).send({
      'guidance.sla.calendar': calendar, 'guidance.sla.holidays': '2026-10-09', 'guidance.reviews.responseHours': 2,
    }).expect(200);
    const s = await activeStudent('calendar', packages.pro);
    const baseline = await prisma.guidanceSubmission.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId, kind: 'BASELINE' } });
    expect(baseline.reviewDueAt).not.toBeNull();
    expect(baseline.reviewSlaSnapshot).toMatchObject({ configured: true, hours: 2, calendar: { ...calendar, holidays: ['2026-10-09'] } });
    const id = await asked(s, QUESTION);
    expect((await row(id)).businessCalendar).toEqual({ ...calendar, holidays: ['2026-10-09'] });
    await prisma.guidanceInquiry.update({ where: { id }, data: { slaMinutes: 120, cycleStartedAt: new Date('2026-10-08T20:00:00+03:00') } });
    await auth(http().patch('/api/settings/admin'), admin).send({
      'guidance.sla.calendar': { timeZone: 'Asia/Riyadh', days: [0, 1, 2, 3, 4], startHour: 8, endHour: 16 },
      'guidance.sla.holidays': '2026-10-10',
      'guidance.reviews.responseHours': 120,
    }).expect(200);
    expect((await thread(id, s.token)).sla.dueAt).toBe(new Date('2026-10-10T20:00:00+03:00').toISOString());
    expect((await row(id)).businessCalendar).toEqual({ ...calendar, holidays: ['2026-10-09'] });
    const stillFrozen = await prisma.guidanceSubmission.findUniqueOrThrow({ where: { id: baseline.id } });
    expect(stillFrozen.reviewDueAt).toEqual(baseline.reviewDueAt);
    expect(stillFrozen.reviewSlaSnapshot).toEqual(baseline.reviewSlaSnapshot);
    await auth(http().patch('/api/settings/admin'), admin).send({
      'guidance.sla.calendar': { timeZone: 'Asia/Riyadh', days: [0, 1, 2, 3, 4], startHour: 9, endHour: 17 },
      'guidance.sla.holidays': '',
      'guidance.reviews.responseHours': null,
    }).expect(200);
  });

  it('العدّاد: طلب المعلومة يوقفه وردّ الطالب يستأنفه، والردّ المفيد يسجّل زمن أول ردّ — للمرشد المعيَّن وحده', async () => {
    const s = await activeStudent('clock');
    const id = await asked(s);
    let t = await thread(id, s.token);
    // الطالب يرى الاسم الأول لمرشده فقط.
    expect(t).toMatchObject({ status: 'WAITING_MENTOR', mentor: 'خالد', milestoneTitle: 'المرحلة الأولى', sla: { hours: 48, breached: false, escalated: false } });
    expect(t.sla.remainingMinutes).toBeGreaterThan(47 * 60);
    expect(t.messages.map((m) => [m.kind, m.from])).toEqual([['QUESTION', 'STUDENT']]);

    // مرشد غير معيَّن: لا يُكشف وجود السؤال. والأدمن يقرأ ولا يجيب.
    await auth(http().get(`/api/guidance/mentor/inquiries/${id}`), other.token).expect(404);
    await mentorAct(id, 'reply', other.token).expect(404);
    await auth(http().get('/api/guidance/mentor/inquiries'), other.token).expect(404);
    const staff = unwrap<Thread>((await auth(http().get(`/api/guidance/mentor/inquiries/${id}`), admin).expect(200)).body);
    expect(staff.mentor).toBe('خالد مرشد الأسئلة');
    await mentorAct(id, 'reply', admin).expect(403);
    const intruder = await seededAccount(app, prisma, 'gq-clock-intruder@gq.test', 'STUDENT');
    await auth(http().get(`/api/guidance/inquiries/${id}`), intruder.token).expect(404);
    await studentMessage(id, intruder.token).expect(404);

    // طلب معلومة: العدّاد يتوقف في القاعدة، وما مضى محفوظ.
    await mentorAct(id, 'request-info', mentor.token, 'أرسل مخرج الاختبار الذي يفشل ونسخة الهجرة التي أضافت الفهرس.').expect(201);
    expect(await row(id)).toMatchObject({ status: 'WAITING_STUDENT', cycleStartedAt: null, firstReplyAt: null });
    expect((await thread(id, s.token)).sla).toMatchObject({ remainingMinutes: null, dueAt: null });
    await mentorAct(id, 'request-info').expect(409);
    await mentorAct(id, 'reply').expect(409);
    expect(await prisma.notification.count({ where: { userId: s.id, title: 'مرشدك يحتاج معلومة ليجيب سؤالك' } })).toBe(1);

    await studentMessage(id, s.token).expect(201);
    const resumed = await row(id);
    expect(resumed.status).toBe('WAITING_MENTOR');
    expect(resumed.cycleStartedAt).not.toBeNull();

    await mentorAct(id, 'reply').expect(201);
    const answered = await row(id);
    expect(answered).toMatchObject({ status: 'ANSWERED', cycleStartedAt: null, cycleElapsedMinutes: 0, breachedAt: null });
    expect(answered.firstReplyAt).not.toBeNull();
    expect(answered.firstResponseMinutes).toBeGreaterThanOrEqual(0);
    // توضيح إضافي بعد الإجابة لا يغيّر العدّاد.
    await mentorAct(id, 'reply', mentor.token, 'وللتأكد: شغّل الاختبار بعد تعديل الفهرس ثم أعد المحاولة.').expect(201);

    // متابعة الطالب دورة جديدة لا تمسّ زمن أول ردّ.
    await studentMessage(id, s.token, 'عدّلت الفهرس وما زال الخطأ يظهر مع موعدين متتاليين — ما السبب؟').expect(201);
    expect(await row(id)).toMatchObject({ status: 'WAITING_MENTOR', firstReplyAt: answered.firstReplyAt, firstResponseMinutes: answered.firstResponseMinutes });
    await mentorAct(id, 'reply').expect(201);
    expect((await row(id)).firstReplyAt).toEqual(answered.firstReplyAt);

    t = await thread(id, s.token);
    expect(t.messages.map((m) => [m.kind, m.from])).toEqual([
      ['QUESTION', 'STUDENT'],
      ['INFO_REQUEST', 'MENTOR'],
      ['FOLLOW_UP', 'STUDENT'],
      ['REPLY', 'MENTOR'],
      ['REPLY', 'MENTOR'],
      ['FOLLOW_UP', 'STUDENT'],
      ['REPLY', 'MENTOR'],
    ]);

    // الرسائل للإضافة فقط — في القاعدة نفسها.
    const message = await prisma.guidanceInquiryMessage.findFirstOrThrow({ where: { inquiryId: id } });
    await expect(prisma.guidanceInquiryMessage.update({ where: { id: message.id }, data: { body: 'عبث' } })).rejects.toThrow(/append-only/);
    await expect(prisma.guidanceInquiryMessage.delete({ where: { id: message.id } })).rejects.toThrow(/append-only/);

    await auth(http().post(`/api/guidance/inquiries/${id}/close`), intruder.token).expect(404);
    await auth(http().post(`/api/guidance/inquiries/${id}/close`), s.token).expect(200);
    await auth(http().post(`/api/guidance/inquiries/${id}/close`), s.token).expect(409);
    await studentMessage(id, s.token).expect(409);
    await mentorAct(id, 'reply').expect(409);
  });

  it('التصعيد قبل تجاوز المهلة ثم تسجيل التجاوز — مرة واحدة لكل دورة، ويتقدّم طابور المرشد', async () => {
    const s = await activeStudent('sla', packages.pro);
    const id = await asked(s, QUESTION);
    const calm = await asked(s, { ...QUESTION, subject: 'سؤال في مهلته عن الفهارس' });
    const started = (await row(id)).cycleStartedAt!;

    // المهمة تفحص كل الأسئلة المنتظرة (ومنها ما تركته اختبارات أخرى)، فالتحقق على هذين السؤالين وإشعاراتهما.
    const noticesFor = (userId: string, title: string, inquiryId: string) =>
      prisma.notification.count({ where: { userId, title, data: { path: ['inquiryId'], equals: inquiryId } } });

    // بعد ١٧ ساعة عمل من ٢٤: بقي أكثر من الربع — لا تصعيد.
    await scheduler.run(addBusinessMinutes(started, 17 * 60));
    expect((await row(id)).escalatedAt).toBeNull();
    // بعد ١٩ ساعة عمل: بقي ٥ (≤ ربع المهلة) — يُصعَّد السؤالان، مرة واحدة مهما أُعيدت المهمة.
    const near = addBusinessMinutes(started, 19 * 60);
    expect((await scheduler.run(near)).escalated).toBeGreaterThanOrEqual(2);
    expect(await scheduler.run(near)).toEqual({ escalated: 0, breached: 0 });
    expect((await row(id)).escalatedAt).toEqual(near);
    expect((await row(calm)).escalatedAt).toEqual(near);
    expect((await row(id)).breachedAt).toBeNull();
    for (const inquiryId of [id, calm]) {
      expect(await noticesFor(adminId, 'سؤال طالب يقترب من مهلة الردّ', inquiryId)).toBe(1);
      expect(await noticesFor(mentor.id, 'سؤال طالبك يقترب من مهلة الردّ', inquiryId)).toBe(1);
    }

    // أُجيب أحدهما قبل المهلة؛ الآخر يتجاوزها فيُسجَّل تجاوزه مرة.
    await mentorAct(calm, 'reply').expect(201);
    const late = new Date(addBusinessMinutes(started, 24 * 60).getTime() + 2 * 60_000);
    expect((await scheduler.run(late)).breached).toBeGreaterThanOrEqual(1);
    expect(await scheduler.run(late)).toEqual({ escalated: 0, breached: 0 });
    expect((await row(id)).breachedAt).toEqual(late);
    expect((await row(calm)).breachedAt).toBeNull();
    expect(await noticesFor(adminId, 'سؤال طالب تجاوز مهلة الردّ', id)).toBe(1);
    expect(await noticesFor(adminId, 'سؤال طالب تجاوز مهلة الردّ', calm)).toBe(0);

    // سؤال قديم لم يُجَب: متجاوز الآن، يتقدّم طابور المرشد، وقائمة المشرف تُظهره.
    await prisma.guidanceInquiry.update({ where: { id }, data: { cycleStartedAt: new Date(Date.now() - 30 * DAY) } });
    const queue = unwrap<{ tasks: { type: string; page: string; inquiryId?: string; remainingMinutes?: number; urgent?: boolean }[]; workload: { openQuestions: number } }>(
      (await auth(http().get('/api/guidance/mentor/dashboard'), mentor.token).expect(200)).body,
    );
    expect(queue.tasks[0]).toMatchObject({ type: 'QUESTION', page: 'inquiry', inquiryId: id, urgent: true });
    expect(queue.tasks[0]!.remainingMinutes).toBeLessThan(0);
    expect(queue.workload.openQuestions).toBeGreaterThanOrEqual(1);
    const mine = unwrap<Summary[]>((await auth(http().get('/api/guidance/mentor/inquiries'), mentor.token).expect(200)).body);
    expect(mine[0]).toMatchObject({ id, sla: { overdue: true, breached: true, escalated: true } });
    expect((await thread(id, s.token)).sla).toMatchObject({ overdue: true, breached: true });
    const all = unwrap<(Summary & { mentor: string | null })[]>((await auth(http().get('/api/guidance/admin/inquiries'), admin).expect(200)).body);
    expect(all.find((q) => q.id === id)).toMatchObject({ mentor: 'خالد مرشد الأسئلة', sla: { breached: true } });
    await auth(http().get('/api/guidance/admin/inquiries'), mentor.token).expect(403);

    // ردّ متأخر على سؤال لم تمرّ عليه المهمة المجدولة: التجاوز يُسجَّل عند الردّ نفسه.
    const unseen = await asked(s, { ...QUESTION, subject: 'سؤال قديم لم تمرّ عليه المهمة' });
    await prisma.guidanceInquiry.update({ where: { id: unseen }, data: { cycleStartedAt: new Date(Date.now() - 30 * DAY) } });
    await mentorAct(unseen, 'reply').expect(201);
    const answeredLate = await row(unseen);
    expect(answeredLate.breachedAt).not.toBeNull();
    expect(answeredLate.firstResponseMinutes).toBeGreaterThan(24 * 60);

    // طلب المعلومة يظهر للطالب إجراءً تالياً: مهلة الردّ متوقفة عليه.
    await mentorAct(id, 'request-info', mentor.token, 'أرسل مخرج الاختبار الذي يفشل ونسخة الهجرة.').expect(201);
    const dash = unwrap<{ next: { kind: string; page: string; inquiryId?: string } }>(
      (await auth(http().get(`/api/guidance/enrollments/${s.enrollmentId}/dashboard`), s.token).expect(200)).body,
    );
    expect(dash.next).toMatchObject({ kind: 'ACT', page: 'inquiries', inquiryId: id });

    // قائمة الإجازات: صيغة خاطئة مرفوضة، وصحيحة تُحفظ.
    await auth(http().patch('/api/settings/admin'), admin).send({ 'guidance.sla.holidays': '23-09-2026' }).expect(400);
    await auth(http().patch('/api/settings/admin'), admin).send({ 'guidance.sla.holidays': '2026-09-23, 2027-02-22' }).expect(200);
  });

  it('الحدود: نهاية المدة توقف السؤال وتبقي القراءة، والمفتاح المطفأ يوقف المسارات والمهمة', async () => {
    const s = await activeStudent('bounds');
    const id = await asked(s);
    await prisma.guidanceEnrollment.update({ where: { id: s.enrollmentId }, data: { endsAt: new Date(Date.now() - HOUR) } });
    await ask(s).expect(404);
    await studentMessage(id, s.token).expect(404);
    expect((await thread(id, s.token)).status).toBe('WAITING_MENTOR');
    expect((await overview(s)).canAsk).toBe(false);
    expect((await thread(id, s.token)).canMessage).toBe(false);
    // مهلة الاطلاع تحفظ التاريخ؛ لا تبدأ أو تستكمل خدمة مراسلة خلالها.
    await mentorAct(id, 'reply').expect(404);

    const pending = await asked(await activeStudent('switch'));
    await prisma.guidanceInquiry.update({ where: { id: pending }, data: { cycleStartedAt: new Date(Date.now() - 30 * DAY) } });
    await setGuidanceEnabled(http, admin, false);
    try {
      await auth(http().get(`/api/guidance/inquiries/${id}`), s.token).expect(404);
      await auth(http().get('/api/guidance/mentor/inquiries'), mentor.token).expect(404);
      await auth(http().get('/api/guidance/admin/inquiries'), admin).expect(404);
      await scheduler.tick();
      expect((await row(pending)).breachedAt).toBeNull();
    } finally {
      await setGuidanceEnabled(http, admin, true);
    }
    await scheduler.tick();
    expect((await row(pending)).breachedAt).not.toBeNull();
  });
});
