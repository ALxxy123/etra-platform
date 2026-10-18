import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  BOOTSTRAP_TOKEN,
  applyTestEnv,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  registerAndVerify,
  resetTestSchema,
  signWebhook,
  unwrap,
} from './e2e-setup';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * المسار المالي كاملاً على قاعدة حقيقية وتطبيق Nest حقيقي:
 * تسجيل → كوبون → دفع → webhook موقّع → تسجيل بالدورة + إصدار الفاتورة.
 *
 * البوابة الخارجية وحدها مُحاكاة (stub على fetch)، فكل ما عداها هو الكود
 * الذي يعمل في الإنتاج.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn(
    '[e2e] TEST_DATABASE_URL غير مضبوط — تُخطّى اختبارات المسار المالي. ' +
      'انظر apps/api/test/README.md',
  );
}

describeE2E('المسار المالي (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;

  const admin = {
    fullName: 'مالك المنصة',
    email: 'owner@etra.test',
    password: 'OwnerPass123',
  };
  const student = {
    fullName: 'طالب الاختبار',
    email: 'student@etra.test',
    password: 'StudentPass123',
  };

  let adminToken = '';
  let studentToken = '';
  let courseId = '';
  /** معرّف الأدمن — يُسنَد مرشداً للدورة ليُختبر انقسام الإيراد. */
  let adminId = '';

  /** روابط الدفع التي «أنشأتها» البوابة الوهمية، بترتيب الإنشاء. */
  const createdLinks: string[] = [];

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();

    // البوابة الخارجية: كل طلب صادر يُجاب محلياً بشكل استجابة StreamPay
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      const id = `sp_${createdLinks.length + 1}`;
      if (url.includes('/payment_links')) {
        createdLinks.push(id);
        return jsonResponse({ id, url: `https://streampay.test/s/${id}` });
      }
      if (url.includes('/products')) {
        return jsonResponse({ id: `prod_${createdLinks.length + 1}` });
      }
      return jsonResponse({});
    });

    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);

    adminToken = await bootstrapAdmin();
    adminId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: admin.email },
        select: { id: true },
      })
    ).id;
    studentToken = await registerAndVerify(http, codes, student);
    courseId = await createPaidCourse();
  }, 120_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  // ─────────────────────────────── التمهيد ───────────────────────────────

  async function bootstrapAdmin(): Promise<string> {
    const res = await http()
      .post('/api/auth/bootstrap-admin')
      .send({ ...admin, token: BOOTSTRAP_TOKEN })
      .expect(201);
    return unwrap<{ accessToken: string }>(res.body).accessToken;
  }

  /**
   * الدورة المدفوعة **بمرشد مُسنَد**.
   *
   * الإسناد شرط لاختبار حصّة المرشد أصلاً: `payments.service` يلتقط
   * `earningMentorId` و`mentorShareAmount` من `course.mentorId` لحظة إنشاء
   * الدفعة، فدورة بلا مرشد تُنتج حصّة `null` ويُنسب إيرادها للمنصة. سلوك صحيح
   * لكنه ليس ما يقيسه فحص التقرير.
   */
  async function createPaidCourse(): Promise<string> {
    const res = await http()
      .post('/api/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'دورة الاختبار',
        slug: 'e2e-course',
        price: 400,
        isFree: false,
        status: 'PUBLISHED',
        mentorId: adminId,
      })
      .expect(201);
    return unwrap<{ id: string }>(res.body).id;
  }

  // ──────────────────────────────── الحالات ────────────────────────────────

  it('يمنع غير الأدمن من إنشاء الكوبونات', async () => {
    await http()
      .post('/api/coupons/admin')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ code: 'HACK', type: 'PERCENTAGE', value: 100 })
      .expect(403);
  });

  it('ينشئ الأدمن كوبوناً ويعاينه الطالب بالمبلغ الصحيح', async () => {
    await http()
      .post('/api/coupons/admin')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'e2e25',
        type: 'PERCENTAGE',
        value: 25,
        scope: 'COURSES',
        maxPerUser: 1,
      })
      .expect(201);

    const res = await http()
      .post('/api/coupons/preview')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ code: 'E2E25', courseId })
      .expect(201);

    const preview = unwrap<{
      originalAmount: number;
      discount: number;
      finalAmount: number;
    }>(res.body);
    expect(preview.originalAmount).toBe(400);
    expect(preview.discount).toBe(100);
    expect(preview.finalAmount).toBe(300);
  });

  it('يرفض الكوبون خارج نطاقه', async () => {
    await http()
      .post('/api/coupons/admin')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'SUBSONLY',
        type: 'FIXED',
        value: 10,
        scope: 'SUBSCRIPTIONS',
      })
      .expect(201);

    const res = await http()
      .post('/api/coupons/preview')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ code: 'SUBSONLY', courseId })
      .expect(400);
    expect(JSON.stringify(res.body)).toContain('لا ينطبق');
  });

  it('دفع دورة بكوبون: webhook موقّع يسجّل الطالب ويصدر فاتورة ويستهلك الكوبون', async () => {
    const checkout = await http()
      .post('/api/payments/course')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ courseId, couponCode: 'E2E25' })
      .expect(201);

    const { payment, paymentUrl } = unwrap<{
      payment: { id: string; amount: string; status: string };
      paymentUrl: string;
    }>(checkout.body);

    expect(Number(payment.amount)).toBe(300);
    expect(payment.status).toBe('PENDING');
    expect(paymentUrl).toContain('streampay.test');

    // الكوبون لم يُستهلك بعد — الدفع لم يتم
    expect(await prisma.couponRedemption.count()).toBe(0);

    /*
     * المسار الذي يستطلعه المتصفّح أثناء انتظار البوابة: يقرأ `PENDING` الآن،
     * وسيقرأ `PAID` بعد الـwebhook أدناه. هذه هي الحلقة التي يقف عليها
     * `EmbeddedCheckout` — تُفحص هنا داخل مسار الشراء الحقيقي لا منفردة.
     */
    const whilePending = await http()
      .get(`/api/payments/mine/${payment.id}`)
      .set('Authorization', `Bearer ${studentToken}`)
      .expect(200);
    expect(unwrap<{ status: string }>(whilePending.body).status).toBe(
      'PENDING',
    );

    // حمولة StreamPay الحقيقية: paymentId تحت data.metadata
    const body = JSON.stringify({
      event_type: 'PAYMENT_SUCCEEDED',
      data: {
        payment: { id: createdLinks[0], amount: 300 },
        currency: 'SAR',
        metadata: { paymentId: payment.id },
      },
    });

    await http()
      .post('/api/payments/webhook')
      .set('x-webhook-signature', signWebhook(body))
      .set('Content-Type', 'application/json')
      .send(body)
      .expect(200);

    const settled = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(settled.status).toBe('PAID');
    expect(Number(settled.discountAmount)).toBe(100);
    expect(Number(settled.originalAmount)).toBe(400);

    // والاستطلاع يرى الانتقال — عند هذه اللحظة يُنادي `onPaid` ويُغلق النافذة.
    const afterWebhook = await http()
      .get(`/api/payments/mine/${payment.id}`)
      .set('Authorization', `Bearer ${studentToken}`)
      .expect(200);
    expect(unwrap<{ status: string }>(afterWebhook.body).status).toBe('PAID');

    // التسجيل بالدورة
    const enrollment = await prisma.enrollment.findFirst({
      where: { courseId, student: { email: student.email } },
    });
    expect(enrollment).not.toBeNull();

    /*
     * الفاتورة. إترا معفاة من ضريبة القيمة المضافة، فلا مبلغ ضريبة — لكن
     * المجموع الفرعي **لا يساوي** الإجمالي متى وُجد خصم: الخصم هو ما يفصل
     * بينهما.
     *
     * ⚠️ صُحّح 2026-08-31: كان هذا الاختبار يتوقّع `subtotal = 300` مع
     * `discountAmount = 100` و`total = 300` — أي `٣٠٠ − ١٠٠ ≠ ٣٠٠`. كان
     * يوثّق عيباً في `invoices.service.ts` (يكتب `subtotal: total` ويتجاهل
     * `originalAmount`) لا سلوكاً مقصوداً، فكانت كل فاتورة عليها كوبون
     * حسابها غير متّسق. أُصلح المصدر وصُحّح التوقّع معه.
     */
    const invoice = await prisma.invoice.findUniqueOrThrow({
      where: { paymentId: payment.id },
    });
    expect(Number(invoice.total)).toBe(300);
    expect(Number(invoice.discountAmount)).toBe(100);
    expect(Number(invoice.subtotal)).toBe(400);
    // الثابتة التي كانت مكسورة: المجموع الفرعي ناقص الخصم يساوي المستحق.
    expect(Number(invoice.subtotal) - Number(invoice.discountAmount)).toBe(
      Number(invoice.total),
    );
    expect(invoice.number).toMatch(/^ETRA-\d{4}-\d{6}$/);

    // استهلاك الكوبون مُسجَّل مرة واحدة وعدّاده زاد
    expect(await prisma.couponRedemption.count()).toBe(1);
    const coupon = await prisma.coupon.findUniqueOrThrow({
      where: { code: 'E2E25' },
    });
    expect(coupon.redemptionCount).toBe(1);
  });

  it('إعادة إرسال نفس الـwebhook لا تكرّر التسجيل ولا استهلاك الكوبون', async () => {
    const payment = await prisma.payment.findFirstOrThrow({
      where: { status: 'PAID' },
    });
    const body = JSON.stringify({
      event_type: 'PAYMENT_SUCCEEDED',
      data: {
        payment: { id: createdLinks[0], amount: 300 },
        metadata: { paymentId: payment.id },
      },
    });

    await http()
      .post('/api/payments/webhook')
      .set('x-webhook-signature', signWebhook(body))
      .set('Content-Type', 'application/json')
      .send(body)
      .expect(200);

    expect(await prisma.couponRedemption.count()).toBe(1);
    expect(await prisma.enrollment.count({ where: { courseId } })).toBe(1);
    expect(await prisma.invoice.count()).toBe(1);
  });

  it('يرفض webhook بتوقيع خاطئ ولا يغيّر شيئاً', async () => {
    // دورة جديدة: الطالب صار مالكاً للأولى، وإعادة شرائها مرفوضة قصداً
    const courseRes = await http()
      .post('/api/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'دورة اختبار التوقيع',
        slug: 'e2e-course-signature',
        price: 150,
        isFree: false,
        status: 'PUBLISHED',
      })
      .expect(201);

    const pending = await http()
      .post('/api/payments/course')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ courseId: unwrap<{ id: string }>(courseRes.body).id })
      .expect(201);
    const paymentId = unwrap<{ payment: { id: string } }>(pending.body).payment
      .id;

    const body = JSON.stringify({
      event_type: 'PAYMENT_SUCCEEDED',
      data: { metadata: { paymentId } },
    });

    await http()
      .post('/api/payments/webhook')
      .set('x-webhook-signature', signWebhook(body, 'wrong-secret'))
      .set('Content-Type', 'application/json')
      .send(body)
      .expect(401);

    const untouched = await prisma.payment.findUniqueOrThrow({
      where: { id: paymentId },
    });
    expect(untouched.status).toBe('PENDING');
  });

  it('يمنع تجاوز حدّ الاستخدام لكل مستخدم', async () => {
    await http()
      .post('/api/coupons/preview')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ code: 'E2E25', courseId })
      .expect(400);
  });

  it('يرفض شراء معسكر يملكه الطالب أصلاً بدل تحصيل مبلغ ثانٍ', async () => {
    const res = await http()
      .post('/api/payments/course')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ courseId })
      .expect(400);
    expect(JSON.stringify(res.body)).toContain('مسجّل في هذا المعسكر');
  });

  it('دفعة معلّقة تحجز حصة الكوبون فلا يُتجاوز الحد بعمليات متوازية', async () => {
    await http()
      .post('/api/coupons/admin')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'HOLD1', type: 'FIXED', value: 50, maxPerUser: 1 })
      .expect(201);

    const courseRes = await http()
      .post('/api/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'دورة الحجز',
        slug: 'e2e-course-3',
        price: 300,
        isFree: false,
        status: 'PUBLISHED',
      })
      .expect(201);
    const holdCourseId = unwrap<{ id: string }>(courseRes.body).id;

    // عملية أولى تبقى معلّقة — لم يُسجَّل استهلاك بعد
    await http()
      .post('/api/payments/course')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ courseId: holdCourseId, couponCode: 'HOLD1' })
      .expect(201);
    expect(
      await prisma.couponRedemption.count({
        where: { coupon: { code: 'HOLD1' } },
      }),
    ).toBe(0);

    // ومع ذلك تُحسب ضمن الحصة، فمحاولة ثانية تُرفض — برسالة تقول الحقيقة
    // (عملية لم تُغلق) لا «استخدمت الكوبون» لمن لم يدفع شيئاً (1.40.0).
    const second = await http()
      .post('/api/coupons/preview')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ code: 'HOLD1', courseId: holdCourseId })
      .expect(400);
    expect(JSON.stringify(second.body)).toContain('لم تُغلق بعد');
  });

  it('كوبون 100% يُنهي الشراء محلياً بلا مرور على البوابة', async () => {
    await http()
      .post('/api/coupons/admin')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'FREE100', type: 'PERCENTAGE', value: 100 })
      .expect(201);

    const freeCourseRes = await http()
      .post('/api/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'دورة مدفوعة أخرى',
        slug: 'e2e-course-2',
        price: 199,
        isFree: false,
        status: 'PUBLISHED',
      })
      .expect(201);
    const secondCourseId = unwrap<{ id: string }>(freeCourseRes.body).id;

    const linksBefore = createdLinks.length;
    const res = await http()
      .post('/api/payments/course')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ courseId: secondCourseId, couponCode: 'FREE100' })
      .expect(201);

    const { payment } = unwrap<{ payment: { id: string; status: string } }>(
      res.body,
    );
    expect(payment.status).toBe('PAID');
    // لم يُنشأ رابط دفع جديد
    expect(createdLinks.length).toBe(linksBefore);

    const enrollment = await prisma.enrollment.findFirst({
      where: { courseId: secondCourseId },
    });
    expect(enrollment).not.toBeNull();
  });

  it('التقارير تعكس المبيعات والخصومات الفعلية', async () => {
    const res = await http()
      .get('/api/reports/admin/overview')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const overview = unwrap<{
      revenue: number;
      orders: number;
      discountGiven: number;
    }>(res.body);
    // 300 (مخصومة) + 0 (مجانية بالكوبون)
    expect(overview.revenue).toBe(300);
    expect(overview.orders).toBe(2);
    expect(overview.discountGiven).toBe(299);

    const couponsRes = await http()
      .get('/api/reports/admin/coupons')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const couponReport = unwrap<{ totalDiscountGiven: number }>(
      couponsRes.body,
    );
    expect(couponReport.totalDiscountGiven).toBe(299);

    // السلسلة الزمنية تملأ الفجوات: كل يوم في المدى حاضر
    const seriesRes = await http()
      .get('/api/reports/admin/revenue?granularity=day')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const series = unwrap<Array<{ revenue: number }>>(seriesRes.body);
    expect(series.length).toBeGreaterThan(28);
    expect(series.reduce((sum, row) => sum + row.revenue, 0)).toBe(300);
  });

  it('تقرير المرشدين ينسب الإيراد للمرشد المسؤول ويقسّمه بالنسبة المضبوطة', async () => {
    const res = await http()
      .get('/api/reports/admin/mentors')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const report = unwrap<{
      mentorSharePct: number;
      totalRevenue: number;
      totalMentorShare: number;
      items: Array<{ name: string; revenue: number; mentorShare: number }>;
    }>(res.body);

    expect(report.mentorSharePct).toBe(40);
    expect(report.totalRevenue).toBe(300);
    expect(report.totalMentorShare).toBe(120);
    expect(report.items[0]?.name).toBe(admin.fullName);
  });

  /**
   * الوجه الآخر للنموذج، وهو الفرق الفعلي بينه وبين سابقه.
   *
   * كان التقرير يحسب الحصة لحظة القراءة وينسبها لمنشئ الدورة، فكانت كل دورة
   * تُظهر حصّة مرشد ولو لم يُسنَد لها أحد. وصار يقرأ لقطة مخزَّنة وقت البيع
   * (`earningMentorId` و`mentorShareAmount`)، فدورة بلا مرشد إيرادها للمنصة
   * كاملاً. بلا هذا الفحص يعود أحد النموذجين بلا أن يرسب شيء.
   */
  it('دورة بلا مرشد مُسنَد: الإيراد للمنصة بحصّة صفر', async () => {
    const noMentorCourseRes = await http()
      .post('/api/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'دورة بلا مرشد',
        slug: 'e2e-course-no-mentor',
        price: 200,
        isFree: false,
        status: 'PUBLISHED',
      })
      .expect(201);
    const noMentorCourseId = unwrap<{ id: string }>(noMentorCourseRes.body).id;

    // اللقطة تُلتقط عند إنشاء الدفعة، فيكفي فحص الصفّ دون المرور بالبوابة.
    const payRes = await http()
      .post('/api/payments/course')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ courseId: noMentorCourseId })
      .expect(201);
    const paymentId = unwrap<{ payment: { id: string } }>(payRes.body).payment
      .id;

    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: paymentId },
      select: { earningMentorId: true, mentorShareAmount: true },
    });

    expect(payment.earningMentorId).toBeNull();
    expect(payment.mentorShareAmount).toBeNull();
  });

  it('يمنع غير الأدمن من قراءة التقارير', async () => {
    await http()
      .get('/api/reports/admin/overview')
      .set('Authorization', `Bearer ${studentToken}`)
      .expect(403);
  });

  it('تغيير سعر الخطة من الإعدادات ينعكس في الخطط المعروضة', async () => {
    await http()
      .patch('/api/settings/admin')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ 'plans.monthly.price': 79 })
      .expect(200);

    const plansRes = await http().get('/api/settings/plans').expect(200);
    const plans = unwrap<Array<{ plan: string; price: number }>>(plansRes.body);
    expect(plans.find((p) => p.plan === 'MONTHLY')?.price).toBe(79);
  });

  /**
   * كان هذا الاختبار يشتري اشتراكاً ويتحقّق أن السعر الجديد سرى عليه. وبيع
   * الاشتراك أُوقف لأنه كان يأخذ مالاً متكرّراً ولا يمنح الوصول لأي محتوى
   * (انظر `payments.controller.ts::paySubscription`)، فصار المتوقَّع رفضاً.
   *
   * ويُفحص هنا لا في الواجهة وحدها: إخفاء الصفحة لا يمنع نداء المسار مباشرة.
   */
  it('شراء الاشتراك موقوف ويردّ رفضاً واضحاً', async () => {
    await http()
      .post('/api/payments/subscription')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ plan: 'MONTHLY' })
      .expect(403);
  });

  it('لا يكشف إعدادات الفوترة الداخلية في الإعدادات العامة', async () => {
    const res = await http().get('/api/settings/public').expect(200);
    const publicSettings = unwrap<Record<string, unknown>>(res.body);
    expect(publicSettings['plans.monthly.price']).toBe(79);
    expect(publicSettings).not.toHaveProperty('invoice.sellerName');
  });
  it('keeps refunded access revoked when a delayed paid event arrives', async () => {
    const payment = await prisma.payment.findFirstOrThrow({
      where: { courseId, status: 'PAID' },
    });
    const postEvent = (event_type: string) => {
      const body = JSON.stringify({
        event_type,
        data: {
          payment: { id: createdLinks[0], amount: 300 },
          metadata: { paymentId: payment.id },
        },
      });
      return http()
        .post('/api/payments/webhook')
        .set('x-webhook-signature', signWebhook(body))
        .set('Content-Type', 'application/json')
        .send(body);
    };
    await postEvent('PAYMENT_REFUNDED').expect(200);
    await postEvent('PAYMENT_SUCCEEDED').expect(200);
    await postEvent('PAYMENT_REFUNDED').expect(200);
    expect(
      await prisma.payment.findUnique({ where: { id: payment.id } }),
    ).toMatchObject({ status: 'REFUNDED', settlementPending: false });
    expect(
      await prisma.enrollment.findFirst({
        where: { courseId, studentId: payment.userId },
      }),
    ).toMatchObject({ status: 'CANCELLED' });
    expect(
      await prisma.walletTransaction.count({
        where: { referenceId: payment.id, type: 'DEBIT' },
      }),
    ).toBe(1);
  });

  it('pages beyond the former 100-row limit and protects admin access', async () => {
    const payment = await prisma.payment.findFirstOrThrow();
    await prisma.payment.createMany({
      data: Array.from({ length: 101 }, () => ({
        userId: payment.userId,
        type: 'ONE_TIME' as const,
        amount: 1,
        currency: 'SAR',
        provider: 'STREAMPAY' as const,
      })),
    });
    const res = await http()
      .get('/api/payments/admin/page?page=3&pageSize=50')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const page = unwrap<{
      items: Array<{ id: string }>;
      total: number;
      page: number;
    }>(res.body);
    expect(page.total).toBeGreaterThan(100);
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.page).toBe(3);
    await http()
      .get('/api/payments/admin/page?page=-1')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
    await http()
      .get('/api/payments/admin/page')
      .set('Authorization', `Bearer ${studentToken}`)
      .expect(403);
  });
});

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}
