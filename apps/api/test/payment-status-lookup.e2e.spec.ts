import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyTestEnv,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  registerAndVerify,
  resetTestSchema,
  unwrap,
} from './e2e-setup';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * `GET /payments/mine/:id` — حالة دفعة واحدة لصاحبها.
 *
 * ## ما يحرسه هذا الملف
 *
 * الملكية. المسار يخدم استطلاع الشراء، فهو يُنادى عشرات المرات في الدقيقة
 * ومعرّفاته تمرّ في سجلّات المتصفّح — أي أن تسريب «هذه الدفعة موجودة لكنها
 * ليست لك» ليس نظرياً.
 *
 * ولذلك ٤٠٤ لا ٤٠٣ **لدفعة الغير**: تمييزهما في رمز الاستجابة يجعل المسار
 * أداةَ استكشافٍ لمعرّفات دفعات المنصّة. وهو نمط `mentorStudentDetail` نفسه
 * في هذا المستودع — الملكيةُ شرطٌ في `where` لا فحصٌ بعد الجلب.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn(
    '[e2e] TEST_DATABASE_URL غير مضبوط — يُتخطّى اختبار حالة الدفعة المفردة.',
  );
}

/** الحالات الفعلية في `enum PaymentStatus` — لا نخترع غيرها. */
const STATUSES = ['PENDING', 'PAID', 'FAILED', 'REFUNDED'] as const;

describeE2E('حالة دفعة واحدة لصاحبها (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;

  let aliceToken = '';
  let bobToken = '';
  let aliceId = '';
  let bobId = '';
  /** دفعة لكل حالة تخصّ أليس. */
  const alicePayments = new Map<string, string>();
  let bobPaymentId = '';

  const alice = {
    fullName: 'أليس المشترية',
    email: 'alice@pay.test',
    password: 'AlicePass123',
  };
  const bob = {
    fullName: 'بوب المشتري',
    email: 'bob@pay.test',
    password: 'BobPass123',
  };

  const bearer = (token: string) => (req: request.Test) =>
    req.set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);

    aliceToken = await registerAndVerify(http, codes, alice);
    bobToken = await registerAndVerify(http, codes, bob);

    const users = await prisma.user.findMany({
      where: { email: { in: [alice.email, bob.email] } },
      select: { id: true, email: true },
    });
    aliceId = users.find((u) => u.email === alice.email)!.id;
    bobId = users.find((u) => u.email === bob.email)!.id;

    const course = await prisma.course.create({
      data: {
        slug: 'pay-status-course',
        title: 'معسكر الحالة',
        kind: 'BOOTCAMP',
        status: 'PUBLISHED',
        price: 300,
      },
    });

    for (const status of STATUSES) {
      const payment = await prisma.payment.create({
        data: {
          userId: aliceId,
          courseId: course.id,
          type: 'ONE_TIME',
          status,
          amount: 300,
          paidAt: status === 'PAID' ? new Date() : null,
          // حقول لا يجوز أن تعبر إلى المتصفّح.
          moyasarPaymentId: `secret-gateway-${status}`,
          mentorShareAmount: 210,
          metadata: { internal: 'gateway-secret' },
        },
      });
      alicePayments.set(status, payment.id);
    }

    const bobPayment = await prisma.payment.create({
      data: {
        userId: bobId,
        courseId: course.id,
        type: 'ONE_TIME',
        status: 'PAID',
        amount: 300,
        paidAt: new Date(),
      },
    });
    bobPaymentId = bobPayment.id;
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('يرى صاحب الدفعة حالتها', async () => {
    const id = alicePayments.get('PAID')!;
    const res = await bearer(aliceToken)(
      http().get(`/api/payments/mine/${id}`),
    ).expect(200);

    expect(
      unwrap<{ id: string; status: string; courseId: string | null }>(res.body),
    ).toEqual({
      id,
      status: 'PAID',
      courseId: expect.any(String),
    });
  });

  /** 🔒 المِحَكّ: معرّف صحيح لدفعة قائمة — لكنها ليست لأليس. */
  it('لا يرى مستخدم دفعة غيره ولو عرف معرّفها', async () => {
    await bearer(aliceToken)(
      http().get(`/api/payments/mine/${bobPaymentId}`),
    ).expect(404);

    // وبوب يراها — فالمنع ملكيةٌ لا عطبٌ في المسار.
    const res = await bearer(bobToken)(
      http().get(`/api/payments/mine/${bobPaymentId}`),
    ).expect(200);
    expect(unwrap<{ status: string }>(res.body).status).toBe('PAID');
  });

  /**
   * ٤٠٤ في الحالتين: «غير موجودة» و«ليست لك» لا يفترقان في الردّ، وإلا صار
   * الفرق بينهما كاشفاً لوجود دفعات الآخرين.
   */
  it('لا يفرّق الردّ بين دفعة غير موجودة ودفعة غير مملوكة', async () => {
    const missing = await bearer(aliceToken)(
      http().get('/api/payments/mine/6f1c9a20-0000-4000-8000-000000000000'),
    ).expect(404);
    const foreign = await bearer(aliceToken)(
      http().get(`/api/payments/mine/${bobPaymentId}`),
    ).expect(404);

    expect(missing.body.message).toEqual(foreign.body.message);
  });

  it('يرفض معرّفاً غير صالح بدل أن يستعلم به', async () => {
    await bearer(aliceToken)(http().get('/api/payments/mine/not-a-uuid')).expect(
      400,
    );
  });

  it('يمنع غير المصادَق', async () => {
    await http()
      .get(`/api/payments/mine/${alicePayments.get('PAID')}`)
      .expect(401);
  });

  it('يعيد كل حالة كما هي في القاعدة', async () => {
    for (const status of STATUSES) {
      const id = alicePayments.get(status)!;
      const res = await bearer(aliceToken)(
        http().get(`/api/payments/mine/${id}`),
      ).expect(200);
      expect(unwrap<{ status: string }>(res.body).status).toBe(status);
    }
  });

  /**
   * أقلّ ردّ ممكن: لا بيانات بوابة ولا حصص ولا مبالغ ولا مستخدم.
   *
   * `courseId` وحده مسموح (منذ 4948ef0): صفحة العودة من الدفع تحتاجه لتفتح
   * للمشتري معسكره مباشرة، وهو معرّف ما اشتراه صاحب الدفعة نفسه — لا يكشف له
   * شيئاً لا يعرفه.
   */
  it('لا يعيد إلا المعرّف والحالة ومعرّف الدورة', async () => {
    const id = alicePayments.get('PAID')!;
    const res = await bearer(aliceToken)(
      http().get(`/api/payments/mine/${id}`),
    ).expect(200);

    const body = unwrap<Record<string, unknown>>(res.body);
    expect(Object.keys(body).sort()).toEqual(['courseId', 'id', 'status']);

    const serialized = JSON.stringify(body);
    for (const secret of [
      'secret-gateway',
      'gateway-secret',
      'mentorShareAmount',
      'amount',
      'metadata',
      'userId',
    ]) {
      expect(serialized).not.toContain(secret);
    }
  });

  /**
   * المسار المفرد لا يقرأ قائمة. الحارس هنا سلوكي لا نصّي: دفعةٌ ثانية
   * لأليس أحدث من المطلوبة — لو كان المسار يقرأ القائمة ويأخذ أوّلها
   * لأعاد الأحدث لا المطلوبة.
   */
  it('يقرأ الدفعة المطلوبة لا أحدث دفعات المستخدم', async () => {
    const older = alicePayments.get('FAILED')!;
    const res = await bearer(aliceToken)(
      http().get(`/api/payments/mine/${older}`),
    ).expect(200);

    expect(unwrap<{ id: string }>(res.body).id).toBe(older);
  });

  /** `/payments/mine` يبقى كما هو — الترقيم لم يُمسّ في هذه الدفعة. */
  it('لا يمسّ عقد قائمة الدفعات القديمة', async () => {
    const res = await bearer(aliceToken)(
      http().get('/api/payments/mine'),
    ).expect(200);

    const list = unwrap<unknown>(res.body);
    expect(Array.isArray(list)).toBe(true);
    expect((list as unknown[]).length).toBe(STATUSES.length);
  });
});
