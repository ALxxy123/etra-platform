import { verifiedMentorEligibility, MENTOR_REQUIREMENTS } from './guidance-e2e-helpers';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyTestEnv,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
  signWebhook,
  unwrap,
} from './e2e-setup';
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

/**
 * جلسات الباقة على قاعدة وتطبيق حقيقيين (§30–§31، AC-08).
 *
 * ما لا تثبته الوحدة: الحجز والرصيد في معاملة واحدة، والفهرسان الجزئيان تحت
 * طلبات متزامنة (موعد واحد لطالبين، حجزان مفتوحان للطالب نفسه)، وأن كل مآل
 * يُغلق قيد الحجز مرة واحدة بالاستهلاك أو التحرير الصحيح، والملكية.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;
const HOUR = 3_600_000;

type View = {
  blocked: string | null;
  nextPurpose: string;
  slots: { id: string; startAt: string; minutes: number }[];
  balance: { granted: number; reserved: number; consumed: number; available: number } | null;
  sessions: { id: string; status: string; purpose: string; summary: string | null; meetingUrl: string | null }[];
};

describeE2E('جلسات الباقة (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin = '';
  let trackId = '';
  let basicId = '';
  let longId = '';
  const mentors: Record<string, { token: string; id: string; guidanceId: string }> = {};
  let nextHour = 48;

  /** مواعيد جديدة لا تتداخل مع ما سبق. */
  async function openSlots(mentor: string, count = 1, minutes = 30): Promise<string[]> {
    const starts = Array.from({ length: count }, () => {
      const d = new Date(Date.now() + nextHour++ * HOUR);
      d.setUTCMinutes(0, 0, 0);
      return d.toISOString();
    });
    await auth(http().post('/api/guidance/mentor/slots'), mentors[mentor]!.token)
      .send({ startsAt: starts, minutes, meetingUrl: 'https://meet.test/room' })
      .expect(201);
    const rows = await prisma.guidanceMentorSlot.findMany({
      where: { mentorId: mentors[mentor]!.guidanceId, startAt: { in: starts.map((s) => new Date(s)) } },
      orderBy: { startAt: 'asc' },
    });
    return rows.map((r) => r.id);
  }

  /** طالب دفع وعُيّن له المرشد. */
  async function assigned(name: string, mentor = 'main', packageId = basicId) {
    const s = await seededAccount(app, prisma, `${name}@gs.test`, 'STUDENT', `طالب ${name}`);
    const e = await paidEnrollment(http, prisma, s.token, packageId, trackId);
    await auth(http().post(`/api/guidance/admin/enrollments/${e.enrollmentId}/assign`), admin)
      .send({ mentorId: mentors[mentor]!.guidanceId, replaceMentorId: null, reason: 'مؤهَّل للمسار وسعته تسمح', requirements: MENTOR_REQUIREMENTS })
      .expect(200);
    return { ...s, ...e };
  }

  const view = async (token: string, enrollmentId: string) =>
    unwrap<View>((await auth(http().get(`/api/guidance/enrollments/${enrollmentId}/sessions`), token).expect(200)).body);
  const book = (token: string, enrollmentId: string, slotId: string) =>
    auth(http().post(`/api/guidance/enrollments/${enrollmentId}/sessions`), token).send({
      slotId,
      agenda: 'أريد مراجعة فهمي للمسار وتحديد التحدي الأساسي',
    });
  const balance = (enrollmentId: string) =>
    prisma.guidanceEntitlementBalance.findUniqueOrThrow({
      where: { enrollmentId_key: { enrollmentId, key: 'mentor.sessions.total' } },
    });

  /** ينقل الجلسة وموعدها إلى `hours` من الآن (سالبة = بدأت). */
  async function move(sessionId: string, hours: number) {
    const session = await prisma.guidanceSession.findUniqueOrThrow({ where: { id: sessionId }, include: { slot: true } });
    const startAt = new Date(Date.now() + hours * HOUR);
    const endAt = new Date(startAt.getTime() + session.slot.minutes * 60_000);
    await prisma.guidanceMentorSlot.update({ where: { id: session.slotId }, data: { startAt, endAt } });
    await prisma.guidanceSession.update({ where: { id: sessionId }, data: { startAt, endAt } });
  }

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    stubStreamPay('sp_gs');
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);
    admin = (await accountAs(http, prisma, codes, 'ADMIN', 'gs-admin@ops.test')).token;
    await setGuidanceEnabled(http, admin, true);
    ({ trackId } = await publishTrack(http, admin, 'gs-backend', ['gs-a', 'gs-b']));
    basicId = await publishPackage(http, admin, 'gs-basic', 'BASIC', 2);
    longId = await publishPackage(http, admin, 'gs-long', 'PRO', 6);
    for (const key of ['main', 'other', 'outsider']) {
      const m = await seededAccount(app, prisma, `gs-${key}@ops.test`, 'MENTOR', `مرشد ${key}`);
      let guidanceId = '';
      if (key !== 'outsider') {
        const res = await auth(http().post('/api/guidance/admin/mentors'), admin)
          .send({ userId: m.id, families: ['PROGRAMMING'], trackIds: [trackId], maxActive: 30, eligibility: verifiedMentorEligibility([trackId]) })
          .expect(201);
        guidanceId = unwrap<{ id: string }>(res.body).id;
      }
      mentors[key] = { ...m, guidanceId };
    }
  }, 300_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  it('المرشد يفتح مواعيده: المستقبل وحده، بلا تداخل مع مواعيده ولا جلساته التعريفية', async () => {
    const token = mentors.main!.token;
    const past = new Date(Date.now() - HOUR).toISOString();
    await auth(http().post('/api/guidance/mentor/slots'), token).send({ startsAt: [past], minutes: 30, meetingUrl: 'https://meet.test/x' }).expect(400);
    const t = new Date(Date.now() + 200 * HOUR);
    t.setUTCMinutes(0, 0, 0);
    const close = new Date(t.getTime() + 15 * 60_000);
    await auth(http().post('/api/guidance/mentor/slots'), token)
      .send({ startsAt: [t.toISOString(), close.toISOString()], minutes: 30, meetingUrl: 'https://meet.test/x' })
      .expect(400);
    await auth(http().post('/api/guidance/mentor/slots'), token).send({ startsAt: [t.toISOString()], minutes: 30, meetingUrl: 'https://meet.test/x' }).expect(201);
    await auth(http().post('/api/guidance/mentor/slots'), token).send({ startsAt: [close.toISOString()], minutes: 30, meetingUrl: 'https://meet.test/x' }).expect(409);

    const intro = new Date(t.getTime() + 5 * HOUR);
    await auth(http().post('/api/guidance/staff/intro/slots'), token).send({ startsAt: [intro.toISOString()], meetingUrl: 'https://meet.test/i' }).expect(201);
    await auth(http().post('/api/guidance/mentor/slots'), token).send({ startsAt: [intro.toISOString()], minutes: 30, meetingUrl: 'https://meet.test/x' }).expect(409);

    await auth(http().get('/api/guidance/mentor/slots'), mentors.outsider!.token).expect(403);
  });

  it('قبل التعيين لا حجز، وبعده التشخيص أولاً من رصيد الباقة وفي معاملة واحدة', async () => {
    const s = await seededAccount(app, prisma, 'pre@gs.test', 'STUDENT');
    const e = await paidEnrollment(http, prisma, s.token, basicId, trackId);
    expect((await view(s.token, e.enrollmentId)).blocked).toBe('NO_MENTOR');
    const [early] = await openSlots('main');
    expect(JSON.stringify((await book(s.token, e.enrollmentId, early!).expect(409)).body)).toContain('لم يُعيَّن لك مرشد');

    const a = await assigned('first');
    const [slot] = await openSlots('main');
    const before = await view(a.token, a.enrollmentId);
    expect(before).toMatchObject({ blocked: null, nextPurpose: 'DIAGNOSIS', balance: { available: 2 } });
    expect(before.slots.map((x) => x.id)).toContain(slot);

    const created = unwrap<{ sessionId: string }>((await book(a.token, a.enrollmentId, slot!).expect(201)).body);
    const session = await prisma.guidanceSession.findUniqueOrThrow({ where: { id: created.sessionId }, include: { reservation: true } });
    expect(session).toMatchObject({ purpose: 'DIAGNOSIS', status: 'BOOKED' });
    expect(session.reservation).toMatchObject({ type: 'RESERVE', quantity: 1, key: 'mentor.sessions.total' });
    expect(await balance(a.enrollmentId)).toMatchObject({ reserved: 1, consumed: 0 });
    expect(await prisma.notification.count({ where: { userId: mentors.main!.id, title: 'حجز جديد في الإرشاد' } })).toBe(1);

    const after = await view(a.token, a.enrollmentId);
    expect(after.blocked).toBe('OPEN_BOOKING');
    expect(after.sessions[0]!.meetingUrl).toBe('https://meet.test/room');
    const [another] = await openSlots('main');
    await book(a.token, a.enrollmentId, another!).expect(409);
  });

  it('موعد مرشد آخر لا يُحجز، ولا موعد أطول من مدة الباقة', async () => {
    const a = await assigned('limits');
    const [foreign] = await openSlots('other');
    const res = await book(a.token, a.enrollmentId, foreign!).expect(409);
    expect(JSON.stringify(res.body)).toContain('غير متاح');
    const [long] = await openSlots('main', 1, 60);
    expect(JSON.stringify((await book(a.token, a.enrollmentId, long!).expect(409)).body)).toContain('أطول');
    expect((await view(a.token, a.enrollmentId)).slots.map((x) => x.id)).not.toContain(long);
  });

  it('موعد واحد لطالبين متزامنين ⇒ حجز واحد، ورصيد الخاسر لم يُمسّ', async () => {
    const [x, y] = [await assigned('race-x'), await assigned('race-y')];
    const [slot] = await openSlots('main');
    const results = await Promise.all([book(x.token, x.enrollmentId, slot!), book(y.token, y.enrollmentId, slot!)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const reserved = (await balance(x.enrollmentId)).reserved + (await balance(y.enrollmentId)).reserved;
    expect(reserved).toBe(1);
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: { in: [x.enrollmentId, y.enrollmentId] }, type: 'RESERVE' } })).toBe(1);
  });

  it('الطالب نفسه بطلبين متزامنين على موعدين ⇒ حجز مفتوح واحد', async () => {
    const a = await assigned('double');
    const [s1, s2] = await openSlots('main', 2);
    const results = await Promise.all([book(a.token, a.enrollmentId, s1!), book(a.token, a.enrollmentId, s2!)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await balance(a.enrollmentId)).toMatchObject({ reserved: 1 });
  });

  it('الإلغاء قبل ٢٤ ساعة يحرّر الرصيد، وبعدها يُستهلك (إلغاء متأخر)', async () => {
    const a = await assigned('cancel');
    const [s1, s2] = await openSlots('main', 2);
    const first = unwrap<{ sessionId: string }>((await book(a.token, a.enrollmentId, s1!).expect(201)).body);
    const onTime = unwrap<{ late: boolean }>((await auth(http().post(`/api/guidance/sessions/${first.sessionId}/cancel`), a.token).expect(200)).body);
    expect(onTime.late).toBe(false);
    expect(await balance(a.enrollmentId)).toMatchObject({ reserved: 0, consumed: 0 });

    const second = unwrap<{ sessionId: string }>((await book(a.token, a.enrollmentId, s2!).expect(201)).body);
    await move(second.sessionId, 6);
    const late = unwrap<{ late: boolean }>((await auth(http().post(`/api/guidance/sessions/${second.sessionId}/cancel`), a.token).expect(200)).body);
    expect(late.late).toBe(true);
    expect(await prisma.guidanceSession.findUniqueOrThrow({ where: { id: second.sessionId } })).toMatchObject({ status: 'LATE_CANCELLED' });
    expect(await balance(a.enrollmentId)).toMatchObject({ reserved: 0, consumed: 1 });
    await auth(http().post(`/api/guidance/sessions/${second.sessionId}/cancel`), a.token).expect(409);
  });

  it('إعادة الجدولة تنقل الحجز بقيده نفسه، ولا تُتاح قبل الموعد بأقل من ٢٤ ساعة', async () => {
    const a = await assigned('move');
    const [s1, s2, s3] = await openSlots('main', 3);
    const created = unwrap<{ sessionId: string }>((await book(a.token, a.enrollmentId, s1!).expect(201)).body);
    const reservationId = (await prisma.guidanceSession.findUniqueOrThrow({ where: { id: created.sessionId } })).reservationId;
    await auth(http().post(`/api/guidance/sessions/${created.sessionId}/reschedule`), a.token).send({ slotId: s2 }).expect(200);
    const moved = await prisma.guidanceSession.findUniqueOrThrow({ where: { id: created.sessionId } });
    expect(moved).toMatchObject({ slotId: s2, rescheduleCount: 1, reservationId, status: 'BOOKED' });
    expect(await balance(a.enrollmentId)).toMatchObject({ reserved: 1 });

    // الموعد الأول عاد متاحاً لغيره.
    const b = await assigned('takes-freed');
    await book(b.token, b.enrollmentId, s1!).expect(201);
    await auth(http().post(`/api/guidance/sessions/${created.sessionId}/reschedule`), a.token).send({ slotId: s1 }).expect(409);

    await move(created.sessionId, 5);
    await auth(http().post(`/api/guidance/sessions/${created.sessionId}/reschedule`), a.token).send({ slotId: s3 }).expect(409);
  });

  it('النتيجة: الاكتمال بعد البدء بملخّص يراه الطالب ويُستهلك الرصيد، والملاحظات الداخلية لا تصله', async () => {
    const a = await assigned('outcome');
    const [slot] = await openSlots('main');
    const created = unwrap<{ sessionId: string }>((await book(a.token, a.enrollmentId, slot!).expect(201)).body);
    const outcome = {
      outcome: 'COMPLETED',
      summary: 'راجعنا التقرير واتفقنا على التحدي الأساسي في بناء واجهة REST',
      nextSteps: 'ابدأ التحدي الأساسي وسلّم أول نسخة',
      internalNotes: 'يحتاج متابعة في الاختبارات — داخلي',
    };
    await auth(http().post(`/api/guidance/mentor/sessions/${created.sessionId}/outcome`), mentors.main!.token).send(outcome).expect(422);
    await move(created.sessionId, -0.5);
    await auth(http().post(`/api/guidance/mentor/sessions/${created.sessionId}/outcome`), mentors.other!.token).send(outcome).expect(404);
    await auth(http().post(`/api/guidance/mentor/sessions/${created.sessionId}/outcome`), mentors.main!.token).send(outcome).expect(200);
    await auth(http().post(`/api/guidance/mentor/sessions/${created.sessionId}/outcome`), mentors.main!.token).send(outcome).expect(409);

    expect(await balance(a.enrollmentId)).toMatchObject({ reserved: 0, consumed: 1 });
    const v = await view(a.token, a.enrollmentId);
    expect(v.nextPurpose).toBe('FOLLOW_UP');
    expect(v.sessions[0]).toMatchObject({ status: 'COMPLETED', summary: outcome.summary, meetingUrl: null });
    expect(JSON.stringify(v)).not.toContain('داخلي');
    expect(await prisma.notification.count({ where: { userId: a.id, title: 'ملخّص جلستك مع المرشد' } })).toBe(1);

    const detail = unwrap<{ internalNotes: string; history: unknown[] }>(
      (await auth(http().get(`/api/guidance/mentor/sessions/${created.sessionId}`), mentors.main!.token).expect(200)).body,
    );
    expect(detail.internalNotes).toContain('داخلي');
    await auth(http().get(`/api/guidance/mentor/sessions/${created.sessionId}`), mentors.other!.token).expect(404);
  });

  it('غياب الطالب بعد مهلة الحضور يُستهلك، وغياب المرشد يسجّله الأدمن ويعود الرصيد (AC-08)', async () => {
    const a = await assigned('absence');
    const [s1, s2] = await openSlots('main', 2);
    const first = unwrap<{ sessionId: string }>((await book(a.token, a.enrollmentId, s1!).expect(201)).body);
    await move(first.sessionId, -0.05);
    await auth(http().post(`/api/guidance/mentor/sessions/${first.sessionId}/outcome`), mentors.main!.token).send({ outcome: 'STUDENT_NO_SHOW' }).expect(422);
    await move(first.sessionId, -0.5);
    await auth(http().post(`/api/guidance/mentor/sessions/${first.sessionId}/outcome`), mentors.main!.token).send({ outcome: 'STUDENT_NO_SHOW' }).expect(200);
    expect(await balance(a.enrollmentId)).toMatchObject({ consumed: 1, reserved: 0 });

    const second = unwrap<{ sessionId: string }>((await book(a.token, a.enrollmentId, s2!).expect(201)).body);
    await move(second.sessionId, -0.5);
    await auth(http().post(`/api/guidance/admin/sessions/${second.sessionId}/mentor-no-show`), admin).send({ reason: 'لم يدخل المرشد الاجتماع' }).expect(200);
    expect(await balance(a.enrollmentId)).toMatchObject({ consumed: 1, reserved: 0, granted: 2 });
    expect(await prisma.guidanceSession.findUniqueOrThrow({ where: { id: second.sessionId } })).toMatchObject({ status: 'MENTOR_NO_SHOW' });
    expect(await prisma.notification.count({ where: { userId: a.id, title: 'نعتذر: لم يحضر المرشد جلستك' } })).toBe(1);
    await auth(http().post(`/api/guidance/admin/sessions/${second.sessionId}/mentor-no-show`), admin).send({ reason: 'تكرار الطلب' }).expect(409);
  });

  it('نفاد الرصيد: لا حجز بعد استهلاك جلسات الباقة', async () => {
    const a = await assigned('exhaust');
    for (const _ of [1, 2]) {
      const [slot] = await openSlots('main');
      const s = unwrap<{ sessionId: string }>((await book(a.token, a.enrollmentId, slot!).expect(201)).body);
      await move(s.sessionId, -0.5);
      await auth(http().post(`/api/guidance/mentor/sessions/${s.sessionId}/outcome`), mentors.main!.token).send({ outcome: 'STUDENT_NO_SHOW' }).expect(200);
    }
    expect((await view(a.token, a.enrollmentId)).blocked).toBe('NO_CREDIT');
    const [slot] = await openSlots('main');
    expect(JSON.stringify((await book(a.token, a.enrollmentId, slot!).expect(409)).body)).toContain('لا رصيد كافٍ');
    expect(await prisma.guidanceSession.count({ where: { enrollmentId: a.enrollmentId, status: 'BOOKED' } })).toBe(0);
  });

  it('إلغاء المرشد لموعد محجوز يحرّر الرصيد ويُبلغ الطالب', async () => {
    const a = await assigned('staff-cancel');
    const [slot] = await openSlots('main');
    const s = unwrap<{ sessionId: string }>((await book(a.token, a.enrollmentId, slot!).expect(201)).body);
    await auth(http().post(`/api/guidance/mentor/slots/${slot}/cancel`), mentors.other!.token).send({ reason: 'ليس موعدي' }).expect(404);
    await auth(http().post(`/api/guidance/mentor/slots/${slot}/cancel`), mentors.main!.token).send({ reason: 'ظرف طارئ' }).expect(204);
    expect(await prisma.guidanceSession.findUniqueOrThrow({ where: { id: s.sessionId } })).toMatchObject({ status: 'CANCELLED_BY_STAFF' });
    expect(await balance(a.enrollmentId)).toMatchObject({ reserved: 0, consumed: 0 });
    expect(await prisma.notification.count({ where: { userId: a.id, title: 'أُلغيت جلستك مع المرشد' } })).toBe(1);
  });

  it('تغيير المرشد والاسترداد يُلغيان الحجز المفتوح ويحرّران رصيده', async () => {
    const a = await assigned('reassign', 'main', longId);
    const [slot] = await openSlots('main');
    const s = unwrap<{ sessionId: string }>((await book(a.token, a.enrollmentId, slot!).expect(201)).body);
    await auth(http().post(`/api/guidance/admin/enrollments/${a.enrollmentId}/assign`), admin)
      .send({ mentorId: mentors.other!.guidanceId, replaceMentorId: mentors.main!.guidanceId, reason: 'تغيير بطلب الطالب لملاءمة المواعيد', requirements: MENTOR_REQUIREMENTS })
      .expect(200);
    expect(await prisma.guidanceSession.findUniqueOrThrow({ where: { id: s.sessionId } })).toMatchObject({ status: 'CANCELLED_BY_STAFF' });
    expect(await balance(a.enrollmentId)).toMatchObject({ reserved: 0 });

    const [otherSlot] = await openSlots('other');
    const s2 = unwrap<{ sessionId: string }>((await book(a.token, a.enrollmentId, otherSlot!).expect(201)).body);
    const link = await prisma.guidanceEnrollmentPayment.findFirstOrThrow({ where: { enrollmentId: a.enrollmentId } });
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: link.paymentId } });
    const body = JSON.stringify({
      event_type: 'PAYMENT_REFUNDED',
      data: { payment: { id: payment.moyasarPaymentId, amount: Number(payment.amount) }, metadata: { paymentId: payment.id } },
    });
    await http().post('/api/payments/webhook').set('x-webhook-signature', signWebhook(body)).set('Content-Type', 'application/json').send(body).expect(200);
    expect(await prisma.guidanceSession.findUniqueOrThrow({ where: { id: s2.sessionId } })).toMatchObject({ status: 'CANCELLED_BY_STAFF', cancelReason: 'refunded' });
    expect(await balance(a.enrollmentId)).toMatchObject({ reserved: 0, granted: 0 });
  });

  it('الملكية والحدود: اشتراك غيرك وجلسة غيرك 404، والمفتاح المطفأ 404', async () => {
    const a = await assigned('owner');
    const b = await assigned('intruder');
    const [slot] = await openSlots('main');
    const s = unwrap<{ sessionId: string }>((await book(a.token, a.enrollmentId, slot!).expect(201)).body);
    await auth(http().get(`/api/guidance/enrollments/${a.enrollmentId}/sessions`), b.token).expect(404);
    // اشتراك غيرك لا يُكشف وجوده.
    await book(b.token, a.enrollmentId, slot!).expect(404);
    await auth(http().post(`/api/guidance/sessions/${s.sessionId}/cancel`), b.token).expect(404);
    await auth(http().get('/api/guidance/admin/sessions'), b.token).expect(403);
    const all = unwrap<{ id: string }[]>((await auth(http().get('/api/guidance/admin/sessions?status=BOOKED'), admin).expect(200)).body);
    expect(all.map((r) => r.id)).toContain(s.sessionId);

    await setGuidanceEnabled(http, admin, false);
    try {
      await auth(http().get(`/api/guidance/enrollments/${a.enrollmentId}/sessions`), a.token).expect(404);
      await auth(http().get('/api/guidance/mentor/slots'), mentors.main!.token).expect(404);
    } finally {
      await setGuidanceEnabled(http, admin, true);
    }
  });
});
