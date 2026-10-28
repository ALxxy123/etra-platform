import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyTestEnv,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
  unwrap,
} from './e2e-setup';
import { accountAs, auth, seededStudent, setGuidanceEnabled } from './guidance-e2e-helpers';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * الجلسة التعريفية المجانية على قاعدة وتطبيق حقيقيين.
 *
 * ما لا تثبته الوحدة: الفهارس الجزئية والأقفال الاستشارية تحت طلبات متزامنة
 * (حجز مزدوج للموعد، حجزان مفتوحان للطالب، تجاوز الحدّ اليومي)، وحدود المضيف،
 * وأن الرابط لا يصل غير الحاجز.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;
const HOUR = 3_600_000;

type Overview = {
  slots: { id: string; startAt: string; hostName: string }[];
  eligibility: { ok: boolean; reason?: string };
  bookings: { id: string; status: string; slot: { meetingUrl: string | null } }[];
};

describeE2E('الجلسة التعريفية المجانية (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin = '';
  let mentor = '';
  let otherMentor = '';
  const students: Record<string, string> = {};

  /** موعد جديد بعد `hoursAhead` ساعة (مرشد افتراضي). */
  async function openSlot(hoursAhead: number, token = mentor): Promise<string> {
    const startsAt = new Date(Date.now() + hoursAhead * HOUR);
    startsAt.setUTCSeconds(0, 0);
    const res = await auth(http().post('/api/guidance/staff/intro/slots'), token)
      .send({ startsAt: [startsAt.toISOString()], meetingUrl: 'https://meet.test/secret-room' })
      .expect(201);
    return unwrap<{ id: string }[]>(res.body)[0]!.id;
  }

  const book = (who: string, slotId: string) =>
    auth(http().post('/api/guidance/intro/bookings'), students[who]!).send({ slotId, reason: 'أريد فهم الباقات وما يناسب هدفي' });

  /** ينقل الموعد إلى الماضي القريب ليُسجَّل حضوره أو غيابه. */
  async function moveToPast(slotId: string) {
    const start = new Date(Date.now() - HOUR);
    await prisma.guidanceIntroSlot.update({
      where: { id: slotId },
      data: { startAt: start, endAt: new Date(start.getTime() + 15 * 60_000) },
    });
  }

  const bookingId = async (slotId: string) =>
    (await prisma.guidanceIntroBooking.findFirstOrThrow({ where: { slotId, status: 'BOOKED' } })).id;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);
    admin = (await accountAs(http, prisma, codes, 'ADMIN', 'gi-admin@ops.test')).token;
    mentor = (await accountAs(http, prisma, codes, 'MENTOR', 'gi-mentor@ops.test', 'أحمد المرشد')).token;
    otherMentor = (await accountAs(http, prisma, codes, 'MENTOR', 'gi-mentor2@ops.test')).token;
    for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) {
      students[name] = (await seededStudent(app, prisma, `gi-${name}@ops.test`)).token;
    }
    await setGuidanceEnabled(http, admin, true);
    // These tests exercise a public introductory booking surface explicitly.
    const openTrack = await prisma.guidanceTrack.create({ data: { slug: 'intro-open-fixture', title: 'مسار مواعيد اختباري', family: 'PROGRAMMING', launchState: 'OPEN' } });
    const creator = await prisma.user.findUniqueOrThrow({ where: { email: 'gi-admin@ops.test' } });
    for (const email of ['gi-mentor@ops.test', 'gi-mentor2@ops.test']) {
      const host = await prisma.user.findUniqueOrThrow({ where: { email } });
      await prisma.guidanceMentor.create({ data: { userId: host.id, families: [], maxActive: 5, createdById: creator.id, tracks: { create: { trackId: openTrack.id } } } });
    }
  }, 300_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  describe('مواعيد المضيف', () => {
    it('المرشد يفتح مواعيد ربع ساعة، والمتداخل يُرفض بقائمة التعارض', async () => {
      const start = new Date(Date.now() + 48 * HOUR);
      start.setUTCSeconds(0, 0);
      await auth(http().post('/api/guidance/staff/intro/slots'), mentor)
        .send({ startsAt: [start.toISOString()], meetingUrl: 'https://meet.test/x' })
        .expect(201);
      const res = await auth(http().post('/api/guidance/staff/intro/slots'), mentor)
        .send({ startsAt: [new Date(start.getTime() + 5 * 60_000).toISOString()], meetingUrl: 'https://meet.test/x' })
        .expect(409);
      expect(JSON.stringify(res.body)).toContain('conflicts');
    });

    it('الطالب لا يفتح مواعيد ⇒ 403', async () => {
      await auth(http().post('/api/guidance/staff/intro/slots'), students.a!)
        .send({ startsAt: [new Date(Date.now() + 50 * HOUR).toISOString()], meetingUrl: 'https://meet.test/x' })
        .expect(403);
    });
  });

  describe('الحجز', () => {
    let slot = '';

    it('المواعيد المتاحة بلا رابط الاجتماع', async () => {
      slot = await openSlot(30);
      const res = await auth(http().get('/api/guidance/intro'), students.a!).expect(200);
      const view = unwrap<Overview>(res.body);
      expect(view.slots.map((s) => s.id)).toContain(slot);
      expect(JSON.stringify(res.body)).not.toContain('secret-room');
    });

    it('طالبان يحجزان الموعد نفسه معاً: ينجح واحد فقط', async () => {
      const results = await Promise.all([book('a', slot), book('b', slot)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await prisma.guidanceIntroBooking.count({ where: { slotId: slot, status: 'BOOKED' } })).toBe(1);
    });

    it('طالب يحجز موعدين معاً: ينجح واحد فقط (حجز مفتوح واحد)', async () => {
      const [s1, s2] = [await openSlot(31), await openSlot(32)];
      const results = await Promise.all([book('c', s1), book('c', s2)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    });

    it('الحاجز وحده يرى الرابط، وغيره لا يلغي حجزه ⇒ 404', async () => {
      const winner = (await prisma.guidanceIntroBooking.findFirstOrThrow({ where: { slotId: slot, status: 'BOOKED' }, include: { user: true } }));
      const owner = winner.user.email === 'gi-a@ops.test' ? 'a' : 'b';
      const stranger = owner === 'a' ? 'b' : 'a';
      const view = unwrap<Overview>((await auth(http().get('/api/guidance/intro'), students[owner]!).expect(200)).body);
      expect(view.bookings[0]!.slot.meetingUrl).toBe('https://meet.test/secret-room');
      await auth(http().post(`/api/guidance/intro/bookings/${winner.id}/cancel`), students[stranger]!).expect(404);
    });

    it('مرشد آخر لا يرى الحجز ولا يسجّل نتيجته ⇒ 404', async () => {
      const id = await bookingId(slot);
      await auth(http().get(`/api/guidance/staff/intro/bookings/${id}`), otherMentor).expect(404);
      await auth(http().post(`/api/guidance/staff/intro/bookings/${id}/outcome`), otherMentor).send({ status: 'NO_SHOW' }).expect(404);
    });

    it('لا نتيجة قبل بدء الموعد ⇒ 409', async () => {
      const id = await bookingId(slot);
      await auth(http().post(`/api/guidance/staff/intro/bookings/${id}/outcome`), mentor)
        .send({ status: 'COMPLETED', outcome: 'INTERESTED' })
        .expect(409);
    });

    it('بعد الجلسة: نتيجة مكتملة، ثم لا جلسة مجانية ثانية لهذا الحساب', async () => {
      const id = await bookingId(slot);
      const owner = (await prisma.guidanceIntroBooking.findUniqueOrThrow({ where: { id }, include: { user: true } })).user.email.slice(3, 4);
      await moveToPast(slot);
      await auth(http().post(`/api/guidance/staff/intro/bookings/${id}/outcome`), mentor)
        .send({ status: 'COMPLETED', outcome: 'INTERESTED', notes: 'يميل لباقة Pro' })
        .expect(200);
      const another = await openSlot(60);
      const res = await book(owner, another).expect(409);
      expect(JSON.stringify(res.body)).toContain('استفدت من جلستك التعريفية');
    });
  });

  describe('الغياب والإلغاء والحدّ اليومي', () => {
    it('الغياب يمنع الحجز المجاني فترة التبريد', async () => {
      const slot = await openSlot(70);
      await book('d', slot).expect(201);
      await moveToPast(slot);
      await auth(http().post(`/api/guidance/staff/intro/bookings/${await bookingId(slot)}/outcome`), mentor)
        .send({ status: 'NO_SHOW' })
        .expect(200);
      const res = await book('d', await openSlot(71)).expect(409);
      expect(JSON.stringify(res.body)).toContain('لا يمكن حجز جلسة مجانية قبل');
    });

    it('الإلغاء المتأخر (أقل من ٢٤ ساعة) يُحتسب ويمنع الحجز التالي', async () => {
      const slot = await openSlot(5);
      const created = unwrap<{ id: string }>((await book('e', slot).expect(201)).body);
      const res = await auth(http().post(`/api/guidance/intro/bookings/${created.id}/cancel`), students.e!).expect(200);
      expect(unwrap<{ status: string }>(res.body).status).toBe('LATE_CANCELLED');
      await book('e', await openSlot(80)).expect(409);
    });

    it('إلغاء الفريق للموعد لا يُحتسب على الطالب', async () => {
      const slot = await openSlot(90);
      await book('f', slot).expect(201);
      await auth(http().post(`/api/guidance/staff/intro/slots/${slot}/cancel`), mentor).send({ reason: 'ظرف طارئ للمرشد' }).expect(204);
      expect((await prisma.guidanceIntroBooking.findFirstOrThrow({ where: { slotId: slot } })).status).toBe('CANCELLED_BY_STAFF');
      await book('f', await openSlot(91)).expect(201);
    });

    it('الحدّ اليومي لا يتجاوزه حجزان متزامنان في اليوم نفسه', async () => {
      await auth(http().patch('/api/settings/admin'), admin).send({ 'guidance.intro.dailyCap': 1 }).expect(200);
      // يوم بعيد لا مواعيد محجوزة فيه بعد — موعدان لمضيفَين مختلفَين في اليوم نفسه.
      const base = new Date(Date.now() + 10 * 24 * HOUR);
      base.setUTCHours(9, 0, 0, 0);
      const [s1, s2] = await Promise.all([
        auth(http().post('/api/guidance/staff/intro/slots'), mentor).send({ startsAt: [base.toISOString()], meetingUrl: 'https://meet.test/x' }).expect(201),
        auth(http().post('/api/guidance/staff/intro/slots'), otherMentor).send({ startsAt: [base.toISOString()], meetingUrl: 'https://meet.test/y' }).expect(201),
      ]).then((rs) => rs.map((r) => unwrap<{ id: string }[]>(r.body)[0]!.id));
      // طالبان بلا أي حجز: g، والخاسر في سباق الموعد الأول (a أو b) — فلا سبب للرفض إلا الحدّ.
      const winners = await prisma.guidanceIntroBooking.findMany({ select: { user: { select: { email: true } } } });
      const used = new Set(winners.map((w) => w.user.email));
      const free = ['a', 'b'].find((name) => !used.has(`gi-${name}@ops.test`))!;
      const results = await Promise.all([book('g', s1!), book(free, s2!)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(JSON.stringify(results.find((r) => r.status === 409)!.body)).toContain('اكتملت جلسات هذا اليوم');
      expect(await prisma.guidanceIntroBooking.count({ where: { status: 'BOOKED', slot: { startAt: base } } })).toBe(1);
    });
  });

  it('المفتاح المطفأ ⇒ 404 للطالب والمرشد', async () => {
    await setGuidanceEnabled(http, admin, false);
    await auth(http().get('/api/guidance/intro'), students.a!).expect(404);
    await auth(http().get('/api/guidance/staff/intro/slots'), mentor).expect(404);
  });
});
