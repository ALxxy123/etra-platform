import { randomUUID } from 'node:crypto';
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
import { accountAs, auth, publishTrack, seededStudent, setGuidanceEnabled } from './guidance-e2e-helpers';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { GuidanceEntitlementLedger } from '../src/modules/guidance/packages/entitlement-ledger.service';

/**
 * الباقات والاشتراك ودفتر الاستحقاقات على قاعدة وتطبيق حقيقيين.
 *
 * البوابة الخارجية وحدها مُحاكاة (fetch)، والـwebhook موقّع ويمرّ بخطّ التسوية
 * العام نفسه. ما يُثبت هنا ولا تثبته الوحدة: الأقفال تحت طلبات متزامنة (منح
 * واحد لأحداث مكرّرة، آخر وحدة رصيد، آخر مقعد)، والفهارس الجزئية، والقيود.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

type Checkout = { enrollmentId: string; paymentId: string; paymentUrl: string };
type Plans = {
  packages: { id: string; tier: string; price: number; entitlements: { key: string }[] }[];
  tracks: { id: string; seats: string }[];
};

describeE2E('باقات الإرشاد والاشتراك (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let ledger: GuidanceEntitlementLedger;
  let admin = '';
  let trackId = '';
  let basicId = '';
  let proId = '';
  let links = 0;

  const student = (email: string) => seededStudent(app, prisma, `${email}@gp.test`);

  const checkout = (token: string, body: { packageId: string; trackId: string; checkoutKey?: string }) =>
    auth(http().post('/api/guidance/enrollments/checkout'), token).send({ checkoutKey: randomUUID(), ...body });

  /** حدث StreamPay موقّع للدفعة بمبلغها المخزّن — بلا فحص الردّ (المتزامن قد يُرفض بـ503). */
  async function sendWebhook(paymentId: string, event = 'PAYMENT_SUCCEEDED') {
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const body = JSON.stringify({
      event_type: event,
      data: {
        payment: { id: payment.moyasarPaymentId, amount: Number(payment.amount) },
        currency: 'SAR',
        metadata: { paymentId },
      },
    });
    return http()
      .post('/api/payments/webhook')
      .set('x-webhook-signature', signWebhook(body))
      .set('Content-Type', 'application/json')
      .send(body);
  }

  async function webhook(paymentId: string, event = 'PAYMENT_SUCCEEDED') {
    const res = await sendWebhook(paymentId, event);
    expect(res.status).toBe(200);
  }

  const enrollment = (id: string) => prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id } });
  const balance = (enrollmentId: string, key = 'mentor.sessions.total') =>
    prisma.guidanceEntitlementBalance.findUniqueOrThrow({ where: { enrollmentId_key: { enrollmentId, key } } });

  /** طالب اشترى ودفع — اشتراكه «بانتظار التعيين» برصيد الباقة. */
  async function paidEnrollment(email: string, packageId = basicId, onTrack = trackId) {
    const s = await student(email);
    const res = await checkout(s.token, { packageId, trackId: onTrack }).expect(201);
    const c = unwrap<Checkout>(res.body);
    await webhook(c.paymentId);
    return { ...s, ...c };
  }

  async function createPackage(slug: string, tier: string, entitlements: { key: string; value: number }[], price: number) {
    const pkg = unwrap<{ id: string }>(
      (await auth(http().post('/api/guidance/admin/packages'), admin).send({ slug, name: slug.toUpperCase(), tier }).expect(201)).body,
    );
    const draft = unwrap<{ id: string }>(
      (await auth(http().post(`/api/guidance/admin/packages/${pkg.id}/versions`), admin).expect(201)).body,
    );
    await auth(http().put(`/api/guidance/admin/package-versions/${draft.id}`), admin)
      .send({ price, durationWeeks: 4, summary: 'باقة اختبار بمحتوى كافٍ', outcome: 'مخرج اختبار', entitlements })
      .expect(200);
    return { packageId: pkg.id, draftId: draft.id };
  }

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes('/payment_links')) {
        links += 1;
        return Response.json({ id: `sp_gp_${links}`, url: `https://streampay.test/s/sp_gp_${links}` });
      }
      if (url.includes('/products')) return Response.json({ id: `prod_gp_${links}` });
      return Response.json({});
    });
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    ledger = app.get(GuidanceEntitlementLedger);
    const codes = await captureOtpCodes(app);
    admin = (await accountAs(http, prisma, codes, 'ADMIN', 'gp-admin@ops.test')).token;
    await setGuidanceEnabled(http, admin, true);
    ({ trackId } = await publishTrack(http, admin, 'gp-backend', ['gp-http', 'gp-sql']));
  }, 300_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  // ─────────────────────────── الكتالوج والنشر ───────────────────────────

  it('لا تُنشر باقة تَعِد بلاب أو خدمة مهنية غير مفعّلة (AC-16)', async () => {
    const { packageId, draftId } = await createPackage(
      'gp-basic',
      'BASIC',
      [
        { key: 'mentor.sessions.total', value: 2 },
        { key: 'project.resubmission_cycles', value: 1 },
        { key: 'labs.credit_limit', value: 600 },
        { key: 'career.mock_interview', value: 1 },
      ],
      349,
    );
    basicId = packageId;
    const refused = await auth(http().post(`/api/guidance/admin/package-versions/${draftId}/publish`), admin).expect(422);
    expect(JSON.stringify(refused.body)).toContain('رصيد اللابات');
    expect(JSON.stringify(refused.body)).toContain('مقابلة تجريبية');

    await auth(http().put(`/api/guidance/admin/package-versions/${draftId}`), admin)
      .send({
        price: 349,
        durationWeeks: 4,
        summary: 'باقة اختبار بمحتوى كافٍ',
        outcome: 'مخرج اختبار',
        entitlements: [
          { key: 'mentor.sessions.total', value: 2 },
          { key: 'project.resubmission_cycles', value: 1 },
          { key: 'mentor.session_minutes', value: 30 },
        ],
      })
      .expect(200);
    await auth(http().post(`/api/guidance/admin/package-versions/${draftId}/publish`), admin).expect(200);

    // المنشور لا يُعدَّل.
    await auth(http().put(`/api/guidance/admin/package-versions/${draftId}`), admin)
      .send({ price: 1, durationWeeks: 4, summary: 'محاولة تعديل المنشور', outcome: 'مخرج آخر', entitlements: [] })
      .expect(409);

    const pro = await createPackage('gp-pro', 'PRO', [{ key: 'mentor.sessions.total', value: 4 }], 749);
    proId = pro.packageId;
    await auth(http().post(`/api/guidance/admin/package-versions/${pro.draftId}/publish`), admin).expect(200);
  });

  it('صفحة الباقات للزائر: المنشور وحده بمزاياه المفعّلة وحالة المقاعد', async () => {
    const plans = unwrap<Plans>((await http().get('/api/guidance/plans').expect(200)).body);
    expect(plans.packages.map((p) => p.tier)).toEqual(['BASIC', 'PRO']);
    const keys = plans.packages.flatMap((p) => p.entitlements.map((e) => e.key));
    expect(keys.some((k) => k.startsWith('labs.') || k.startsWith('career.'))).toBe(false);
    expect(plans.tracks).toEqual([expect.objectContaining({ id: trackId, seats: 'UNLIMITED' })]);
    // لا أرقام سعة للزائر.
    expect(JSON.stringify(plans)).not.toMatch(/capacity|"used"/);
  });

  it('مسودة جديدة تنسخ المنشور، ونشرها يُقاعد السابق — والقائم على لقطته', async () => {
    const buyer = await paidEnrollment('snapshot');
    const draft = unwrap<{ id: string; price: number }>(
      (await auth(http().post(`/api/guidance/admin/packages/${basicId}/versions`), admin).expect(201)).body,
    );
    expect(draft.price).toBe(349);
    await auth(http().post(`/api/guidance/admin/packages/${basicId}/versions`), admin).expect(409);
    await auth(http().put(`/api/guidance/admin/package-versions/${draft.id}`), admin)
      .send({ price: 399, durationWeeks: 4, summary: 'باقة اختبار بمحتوى كافٍ', outcome: 'مخرج الاختبار', entitlements: [{ key: 'mentor.sessions.total', value: 2 }, { key: 'project.resubmission_cycles', value: 2 }] })
      .expect(200);
    await auth(http().post(`/api/guidance/admin/package-versions/${draft.id}/publish`), admin).expect(200);

    const versions = await prisma.guidancePackageVersion.findMany({ where: { packageId: basicId }, orderBy: { version: 'asc' } });
    expect(versions.map((v) => v.status)).toEqual(['RETIRED', 'PUBLISHED']);
    // المشتري السابق على لقطته: دورة إعادة تسليم واحدة لا اثنتان.
    expect((await balance(buyer.enrollmentId, 'project.resubmission_cycles')).granted).toBe(1);
    expect((await enrollment(buyer.enrollmentId)).entitlementSnapshot).toContainEqual({ key: 'project.resubmission_cycles', value: 1 });
  });

  // ─────────────────────────── الشراء والتسوية ───────────────────────────

  it('الشراء: دفعة عامة بلا عمود إرشاد، والاشتراك ينتظر الدفع ثم «بانتظار التعيين» بلا بدء مدة', async () => {
    const s = await student('buyer');
    const key = randomUUID();
    const res = await checkout(s.token, { packageId: proId, trackId, checkoutKey: key }).expect(201);
    const c = unwrap<Checkout>(res.body);
    expect(c.paymentUrl).toContain('streampay.test');

    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: c.paymentId } });
    expect(payment).toMatchObject({ courseId: null, subscriptionId: null, status: 'PENDING' });
    expect(payment.metadata).toMatchObject({ product: 'guidance_package', returnPath: '/guidance/checkout/result' });
    expect(await enrollment(c.enrollmentId)).toMatchObject({ status: 'PENDING_PAYMENT', paidAt: null });

    // النقرة الثانية بالمفتاح نفسه لا تفتح دفعة ثانية.
    await checkout(s.token, { packageId: proId, trackId, checkoutKey: key }).expect(409);

    await webhook(c.paymentId);
    const paid = await enrollment(c.enrollmentId);
    expect(paid).toMatchObject({ status: 'PENDING_MATCH', startsAt: null, endsAt: null, holdExpiresAt: null });
    expect(paid.paidAt).not.toBeNull();
    expect(await balance(c.enrollmentId)).toMatchObject({ granted: 4, reserved: 0, consumed: 0 });
    expect(await prisma.invoice.count({ where: { paymentId: c.paymentId } })).toBe(1);

    const mine = unwrap<{ enrollments: { id: string; status: string; balances: { key: string; available: number }[] }[] }>(
      (await auth(http().get('/api/guidance/enrollments/mine'), s.token).expect(200)).body,
    );
    expect(mine.enrollments).toEqual([
      expect.objectContaining({
        id: c.enrollmentId,
        status: 'PENDING_MATCH',
        balances: [expect.objectContaining({ key: 'mentor.sessions.total', available: 4 })],
      }),
    ]);

    await checkout(s.token, { packageId: basicId, trackId }).expect(409);
  });

  it('السعر حسب المجال: سعر مجال المسار في العرض والدفعة، والقائم لا يتغيّر بتغيير السعر', async () => {
    const { trackId: dataTrack } = await publishTrack(http, admin, 'gp-data', ['gp-d1', 'gp-d2'], 'DATA_ANALYTICS');
    const sessions = [{ key: 'mentor.sessions.total', value: 4 }];
    const { packageId, draftId } = await createPackage('gp-domain', 'PRO', sessions, 500);
    const content = (dataPrice: number) => ({
      price: 500,
      domainPrices: [{ family: 'DATA_ANALYTICS', price: dataPrice }],
      durationWeeks: 8,
      summary: 'باقة اختبار بمحتوى كافٍ',
      outcome: 'مخرج اختبار',
      entitlements: sessions,
    });
    await auth(http().put(`/api/guidance/admin/package-versions/${draftId}`), admin).send(content(650)).expect(200);
    await auth(http().post(`/api/guidance/admin/package-versions/${draftId}/publish`), admin).expect(200);

    type PricedPlans = { packages: { id: string; priceFrom: number; trackPrices: Record<string, number> }[] };
    const priced = async () =>
      unwrap<PricedPlans>((await http().get('/api/guidance/plans').expect(200)).body).packages.find((p) => p.id === packageId)!;
    expect(await priced()).toMatchObject({ priceFrom: 500, trackPrices: { [trackId]: 500, [dataTrack]: 650 } });

    const s = await student('domain');
    const c = unwrap<Checkout>((await checkout(s.token, { packageId, trackId: dataTrack }).expect(201)).body);
    expect(Number((await prisma.payment.findUniqueOrThrow({ where: { id: c.paymentId } })).amount)).toBe(650);
    expect(Number((await enrollment(c.enrollmentId)).price)).toBe(650);
    await webhook(c.paymentId);

    // الأدمن يغيّر سعر المجال بإصدار جديد ⇒ الجديد للمشترين القادمين، والقائم على ما دفع.
    const next = unwrap<{ id: string }>(
      (await auth(http().post(`/api/guidance/admin/packages/${packageId}/versions`), admin).expect(201)).body,
    );
    await auth(http().put(`/api/guidance/admin/package-versions/${next.id}`), admin).send(content(700)).expect(200);
    await auth(http().post(`/api/guidance/admin/package-versions/${next.id}/publish`), admin).expect(200);
    expect((await priced()).trackPrices[dataTrack]).toBe(700);
    const mine = unwrap<{ enrollments: { id: string; price: number }[] }>(
      (await auth(http().get('/api/guidance/enrollments/mine'), s.token).expect(200)).body,
    );
    expect(mine.enrollments.find((e) => e.id === c.enrollmentId)?.price).toBe(650);

    // مجال مكرّر يُرفض عند الحفظ.
    await auth(http().post(`/api/guidance/admin/packages/${packageId}/versions`), admin).expect(201);
    const draft = await prisma.guidancePackageVersion.findFirstOrThrow({ where: { packageId, status: 'DRAFT' } });
    await auth(http().put(`/api/guidance/admin/package-versions/${draft.id}`), admin)
      .send({ ...content(700), domainPrices: [{ family: 'AI', price: 600 }, { family: 'AI', price: 610 }] })
      .expect(400);
  });

  it('webhook مكرّر ومتزامن ⇒ منح واحد', async () => {
    const s = await student('dup');
    const c = unwrap<Checkout>((await checkout(s.token, { packageId: proId, trackId }).expect(201)).body);
    await Promise.all([sendWebhook(c.paymentId), sendWebhook(c.paymentId), sendWebhook(c.paymentId)]);
    await webhook(c.paymentId);

    expect(await balance(c.enrollmentId)).toMatchObject({ granted: 4 });
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: c.enrollmentId, type: 'GRANT' } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: s.id, title: 'تأكّد اشتراكك في إرشاد إترا' } })).toBe(1);
  });

  // ─────────────────────────── دفتر الاستحقاقات ───────────────────────────

  it('طلبان متزامنان على آخر وحدة: ينجح واحد فقط', async () => {
    const e = await paidEnrollment('last-unit');
    await ledger.reserve({ enrollmentId: e.enrollmentId, key: 'mentor.sessions.total', quantity: 1, idempotencyKey: `t:${e.id}:0`, reason: 'test' });
    const results = await Promise.allSettled(
      [1, 2].map((n) =>
        ledger.reserve({ enrollmentId: e.enrollmentId, key: 'mentor.sessions.total', quantity: 1, idempotencyKey: `t:${e.id}:${n}`, reason: 'test' }),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await balance(e.enrollmentId)).toMatchObject({ granted: 2, reserved: 2 });
  });

  it('عشرة طلبات متزامنة فوق حصة Basic: لا يتجاوز الرصيد', async () => {
    const e = await paidEnrollment('quota');
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, n) =>
        ledger.reserve({ enrollmentId: e.enrollmentId, key: 'mentor.sessions.total', quantity: 1, idempotencyKey: `q:${e.id}:${n}`, reason: 'test' }),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    expect(await balance(e.enrollmentId)).toMatchObject({ granted: 2, reserved: 2, consumed: 0 });
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: e.enrollmentId, type: 'RESERVE' } })).toBe(2);
  });

  it('الحجز يُغلق مرة واحدة، والمفتاح المكرّر يعيد النتيجة بلا أثر', async () => {
    const e = await paidEnrollment('settle');
    const reserved = await ledger.reserve({
      enrollmentId: e.enrollmentId,
      key: 'mentor.sessions.total',
      quantity: 1,
      idempotencyKey: `s:${e.id}:r`,
      reason: 'session',
    });
    const again = await ledger.reserve({
      enrollmentId: e.enrollmentId,
      key: 'mentor.sessions.total',
      quantity: 1,
      idempotencyKey: `s:${e.id}:r`,
      reason: 'session',
    });
    expect(again).toEqual({ entryId: reserved.entryId, replayed: true });

    const closes = await Promise.allSettled([
      ledger.consume({ reservationId: reserved.entryId, idempotencyKey: `s:${e.id}:c`, reason: 'done' }),
      ledger.release({ reservationId: reserved.entryId, idempotencyKey: `s:${e.id}:x`, reason: 'cancel' }),
    ]);
    expect(closes.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const after = await balance(e.enrollmentId);
    expect(after).toMatchObject({ granted: 2, reserved: 0 });
    expect([0, 1]).toContain(after.consumed);
    expect(
      await prisma.guidanceCreditLedger.count({ where: { reservationId: reserved.entryId, type: { in: ['CONSUME', 'RELEASE'] } } }),
    ).toBe(1);

    // استخدم مفتاح العملية التي فازت فعلاً؛ ترتيب فوز CONSUME/RELEASE غير مضمون.
    const closedKey = closes[0]?.status === 'fulfilled' ? `s:${e.id}:c` : `s:${e.id}:x`;
    // مفتاح عملية أعيد استعماله لنوع آخر ⇒ خطأ لا «نجاح».
    await expect(
      ledger.reserve({ enrollmentId: e.enrollmentId, key: 'mentor.sessions.total', quantity: 1, idempotencyKey: closedKey, reason: 'x' }),
    ).rejects.toThrow();
  });

  it('القيد في القاعدة يمنع رصيداً سالباً حتى لو تجاوزه الكود', async () => {
    const e = await paidEnrollment('check');
    await expect(
      prisma.guidanceEntitlementBalance.update({
        where: { enrollmentId_key: { enrollmentId: e.enrollmentId, key: 'mentor.sessions.total' } },
        data: { consumed: 3 },
      }),
    ).rejects.toThrow(/guidance_balances_within_granted/);
  });

  // ─────────────────────────── السعة والانتظار (AC-03) ───────────────────────────

  it('آخر مقعد بطلبين متزامنين ⇒ واحد يدفع والآخر للانتظار', async () => {
    const { trackId: small } = await publishTrack(http, admin, 'gp-small', ['gp-s1', 'gp-s2']);
    await auth(http().put(`/api/guidance/admin/tracks/${small}/capacity`), admin).send({ capacity: 1 }).expect(200);
    const [x, y] = [await student('seat-x'), await student('seat-y')];
    const results = await Promise.all([
      checkout(x.token, { packageId: basicId, trackId: small }),
      checkout(y.token, { packageId: basicId, trackId: small }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const loser = results[0]!.status === 409 ? x : y;
    const winner = loser === x ? y : x;

    const plans = unwrap<Plans>((await http().get('/api/guidance/plans').expect(200)).body);
    expect(plans.tracks.find((t) => t.id === small)?.seats).toBe('FULL');

    await auth(http().post('/api/guidance/waitlist'), loser.token).send({ trackId: small, packageId: basicId }).expect(201);
    await auth(http().post('/api/guidance/waitlist'), loser.token).send({ trackId: small }).expect(409);
    await auth(http().post(`/api/guidance/admin/tracks/${small}/waitlist/notify`), admin).expect(409);

    // مهلة المقعد انقضت قبل الدفع ⇒ المقعد يعود لغيره.
    const held = await prisma.guidanceEnrollment.findFirstOrThrow({ where: { userId: winner.id, trackId: small } });
    await prisma.guidanceEnrollment.update({ where: { id: held.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    const late = unwrap<Checkout>((await checkout(loser.token, { packageId: basicId, trackId: small }).expect(201)).body);
    await webhook(late.paymentId);

    // ثم وصلت دفعة الأول متأخرة: دفع ⇒ يُفعَّل وينتظر التعيين، ويُنبَّه الأدمن.
    const winnerPayment = await prisma.guidanceEnrollmentPayment.findFirstOrThrow({ where: { enrollmentId: held.id } });
    await webhook(winnerPayment.paymentId);
    expect(await enrollment(held.id)).toMatchObject({ status: 'PENDING_MATCH' });
    expect(await prisma.notification.count({ where: { title: 'مسار إرشاد تجاوز سعته' } })).toBeGreaterThan(0);

    // رفع السعة يفتح مقاعد للمنتظرين.
    const third = await student('seat-z');
    await auth(http().post('/api/guidance/waitlist'), third.token).send({ trackId: small }).expect(201);
    await auth(http().put(`/api/guidance/admin/tracks/${small}/capacity`), admin).send({ capacity: 3 }).expect(200);
    const notified = unwrap<{ notified: number }>(
      (await auth(http().post(`/api/guidance/admin/tracks/${small}/waitlist/notify`), admin).expect(200)).body,
    );
    expect(notified.notified).toBeGreaterThanOrEqual(1);
    expect(await prisma.notification.count({ where: { userId: third.id, title: 'توفّر مقعد في مسار إرشاد' } })).toBe(1);
    // من اشترك بعد انتظاره خرج من القائمة — لا يأخذ إشعار مقعد.
    expect(await prisma.guidanceWaitlistEntry.findFirstOrThrow({ where: { userId: loser.id, trackId: small } })).toMatchObject({ status: 'CONVERTED' });
    expect(await prisma.notification.count({ where: { userId: loser.id, title: 'توفّر مقعد في مسار إرشاد' } })).toBe(0);
  });

  // ─────────────────────────── الاستبدال والفشل والاسترداد ───────────────────────────

  it('محاولة مستبدلة تصل دفعتها ⇒ تُحيا وتُلغى الأحدث غير المدفوعة', async () => {
    const s = await student('revive');
    const first = unwrap<Checkout>((await checkout(s.token, { packageId: basicId, trackId }).expect(201)).body);
    const second = unwrap<Checkout>((await checkout(s.token, { packageId: proId, trackId }).expect(201)).body);
    expect(await enrollment(first.enrollmentId)).toMatchObject({ status: 'CANCELLED', cancelReason: 'replaced' });

    await webhook(first.paymentId);
    expect(await enrollment(first.enrollmentId)).toMatchObject({ status: 'PENDING_MATCH' });
    expect(await enrollment(second.enrollmentId)).toMatchObject({ status: 'CANCELLED', cancelReason: 'superseded_by_paid' });

    // ثم دفع الثانية أيضاً ⇒ لا منح مزدوج، والأدمن يُبلَّغ للاسترداد.
    await webhook(second.paymentId);
    expect(await enrollment(second.enrollmentId)).toMatchObject({ status: 'CANCELLED' });
    expect(await prisma.guidanceEntitlementBalance.count({ where: { enrollmentId: second.enrollmentId } })).toBe(0);
    expect(await prisma.notification.count({ where: { title: 'دفعة إرشاد مكرّرة تحتاج استرداداً' } })).toBeGreaterThan(0);
  });

  it('فشل الدفع يحرّر المقعد فوراً', async () => {
    const s = await student('failed');
    const c = unwrap<Checkout>((await checkout(s.token, { packageId: basicId, trackId }).expect(201)).body);
    await webhook(c.paymentId, 'PAYMENT_FAILED');
    expect(await enrollment(c.enrollmentId)).toMatchObject({ status: 'CANCELLED', cancelReason: 'payment_failed' });
    expect(await prisma.guidanceEnrollmentPayment.findUniqueOrThrow({ where: { paymentId: c.paymentId } })).toMatchObject({ status: 'FAILED' });
    await checkout(s.token, { packageId: basicId, trackId }).expect(201);
  });

  it('الاسترداد يسحب المتاح ويُلغي الاشتراك، والمكرّر لا يغيّر شيئاً', async () => {
    const e = await paidEnrollment('refund', proId);
    const r = await ledger.reserve({ enrollmentId: e.enrollmentId, key: 'mentor.sessions.total', quantity: 1, idempotencyKey: `rf:${e.id}`, reason: 'session' });
    await ledger.consume({ reservationId: r.entryId, idempotencyKey: `rf:${e.id}:c`, reason: 'done' });

    await webhook(e.paymentId, 'PAYMENT_REFUNDED');
    await webhook(e.paymentId, 'PAYMENT_REFUNDED');
    expect(await enrollment(e.enrollmentId)).toMatchObject({ status: 'CANCELLED', cancelReason: 'refunded' });
    expect(await balance(e.enrollmentId)).toMatchObject({ granted: 1, consumed: 1, reserved: 0 });
    expect(await prisma.guidanceCreditLedger.count({ where: { enrollmentId: e.enrollmentId, type: 'REVOKE' } })).toBe(1);
    expect(await prisma.guidanceEnrollmentPayment.findUniqueOrThrow({ where: { paymentId: e.paymentId } })).toMatchObject({ status: 'REFUNDED' });
  });

  // ─────────────────────────── الحدود ───────────────────────────

  it('الطالب لا يصل لمسارات الأدمن، والزائر لا يشتري', async () => {
    const s = await student('bounds');
    await auth(http().get('/api/guidance/admin/packages'), s.token).expect(403);
    await http().post('/api/guidance/enrollments/checkout').send({ packageId: basicId, trackId, checkoutKey: randomUUID() }).expect(401);
  });

  it('المفتاح المطفأ ⇒ 404 للباقات والشراء، للأدمن أيضاً', async () => {
    await setGuidanceEnabled(http, admin, false);
    try {
      await http().get('/api/guidance/plans').expect(404);
      await auth(http().get('/api/guidance/admin/packages'), admin).expect(404);
      const s = await student('killed');
      await checkout(s.token, { packageId: basicId, trackId }).expect(404);
    } finally {
      await setGuidanceEnabled(http, admin, true);
    }
  });
});
