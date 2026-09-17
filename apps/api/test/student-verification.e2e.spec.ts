import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyTestEnv,
  BOOTSTRAP_TOKEN,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  registerAndVerify,
  resetTestSchema,
  unwrap,
} from './e2e-setup';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * التوثيق الطلابي وخصمه، على قاعدة وتطبيق حقيقيين.
 *
 * أهمّ ما يُختبر هنا: أن **السعر المعروض هو السعر المحاسَب**. المعاينة
 * والتسعيرة وإنشاء الدفعة ثلاثة مسارات، واتفاقها لا يمكن التحقق منه إلا
 * بتشغيلها كلها على نفس المستخدم والدورة.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('التوثيق الطلابي وخصمه (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let codes: Map<string, string>;

  let studentToken: string;
  let adminToken: string;
  let adminId: string;
  let studentId: string;
  let courseId: string;

  const student = {
    fullName: 'طالب جامعي',
    email: 'uni-student@ops.test',
    password: 'UniPass123',
  };
  const other = {
    fullName: 'طالب آخر',
    email: 'uni-other@ops.test',
    password: 'UniPass123',
  };

  const UNI_EMAIL = 'student@ksu.edu.sa';
  const LIST_PRICE = 400;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();

    // البوابة الخارجية تُجاب محلياً — بلا هذا يذهب إنشاء الدفعة إلى StreamPay
    // الحقيقي بمفاتيح اختبار فيردّ ٤٠١. نفس أسلوب `payment-flow.e2e.spec.ts`.
    // ولا يؤثّر على التقاط رموز البريد: ذاك يعترض `MailService.send` نفسها.
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      const body = url.includes('/payment_links')
        ? { id: 'sp_1', url: 'https://streampay.test/s/sp_1' }
        : url.includes('/products')
          ? { id: 'prod_1' }
          : {};
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());

    const bootstrap = await http()
      .post('/api/auth/bootstrap-admin')
      .send({
        fullName: 'مدير التوثيق',
        email: 'verification-admin@ops.test',
        password: 'OwnerPass123',
        token: BOOTSTRAP_TOKEN,
      })
      .expect(201);
    const owner = unwrap<{ accessToken: string; user: { id: string } }>(
      bootstrap.body,
    );
    adminToken = owner.accessToken;
    adminId = owner.user.id;
    codes = await captureOtpCodes(app);
    studentToken = await registerAndVerify(http, codes, student);
    studentId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: student.email },
        select: { id: true },
      })
    ).id;

    await prisma.university.create({
      data: {
        name: 'جامعة الملك سعود',
        slug: 'ksu',
        acceptedDomains: ['ksu.edu.sa'],
        active: true,
      },
    });

    const mentor = await prisma.user.create({
      data: {
        email: 'uni-mentor@ops.test',
        fullName: 'مرشد',
        role: 'MENTOR',
        status: 'ACTIVE',
      },
    });
    const category = await prisma.category.create({
      data: { name: 'برمجة', slug: 'programming' },
    });
    const course = await prisma.course.create({
      data: {
        title: 'معسكر مدفوع',
        slug: 'paid-bootcamp',
        description: 'وصف',
        price: LIST_PRICE,
        isFree: false,
        status: 'PUBLISHED',
        kind: 'BOOTCAMP',
        categoryId: category.id,
        mentorId: mentor.id,
        createdById: mentor.id,
      },
    });
    courseId = course.id;
  }, 180_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await app?.close();
  });

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  it('الجامعات المدعومة عامّة وبلا كشف نطاقاتها', async () => {
    const res = await http()
      .get('/api/student-verification/universities')
      .expect(200);
    const list = unwrap<Record<string, unknown>[]>(res.body);
    // القائمة تحوي الجامعات المزروعة بهجرة `seed_saudi_universities` أيضاً —
    // e2e تبني المخطط بالهجرات نفسها التي تُطبَّق على الإنتاج.
    expect(list.map((u) => u.name)).toContain('جامعة الملك سعود');
    // النطاقات سطح استكشاف — لا تُعاد للعامة، لأي جامعة.
    for (const university of list) {
      expect(university).not.toHaveProperty('acceptedDomains');
    }
  });

  it('قبل التوثيق: التسعيرة بسعر القائمة كاملاً', async () => {
    const res = await http()
      .post('/api/payments/quote')
      .set(auth(studentToken))
      .send({ courseId })
      .expect(200);
    const quote = unwrap<{ total: number; studentDiscount: number }>(res.body);
    expect(quote.total).toBe(LIST_PRICE);
    expect(quote.studentDiscount).toBe(0);
  });

  it('نطاق غير مدعوم يُردّ supported:false لا خطأً', async () => {
    const res = await http()
      .post('/api/student-verification/request-otp')
      .set(auth(studentToken))
      .send({ universityEmail: 'someone@gmail.com' })
      .expect(200);
    expect(unwrap<{ supported: boolean }>(res.body).supported).toBe(false);
  });

  it('يوثّق البريد الجامعي بالرمز الواصل إليه', async () => {
    const request1 = await http()
      .post('/api/student-verification/request-otp')
      .set(auth(studentToken))
      .send({ universityEmail: UNI_EMAIL })
      .expect(200);
    expect(unwrap<{ supported: boolean }>(request1.body).supported).toBe(true);

    // الرمز يُقرأ من رسالة البريد لا من القاعدة — المخزَّن بصمته لا نصّه.
    const code = codes.get(UNI_EMAIL);
    expect(code).toBeDefined();

    await http()
      .post('/api/student-verification/verify-otp')
      .set(auth(studentToken))
      .send({ code })
      .expect(200);

    const res = await http()
      .get('/api/student-verification/me')
      .set(auth(studentToken))
      .expect(200);
    const status = unwrap<{ verified: boolean; discountPct: number }>(res.body);
    expect(status.verified).toBe(true);
    expect(status.discountPct).toBe(20);
  });

  it('the admin can find verified university emails and receives the activation notice', async () => {
    const response = await http()
      .get('/api/student-verification/admin/verified')
      .query({
        q: UNI_EMAIL.toUpperCase(),
        method: 'UNIVERSITY_EMAIL',
        status: 'active',
      })
      .set(auth(adminToken))
      .expect(200);
    const result = unwrap<{
      items: { id: string; studentEmail: string; verified: boolean }[];
      total: number;
    }>(response.body);
    expect(result.total).toBe(1);
    expect(result.items[0]).toMatchObject({
      id: studentId,
      studentEmail: UNI_EMAIL,
      verified: true,
    });
    expect(result.items[0]).not.toHaveProperty('passwordHash');
    expect(
      await prisma.notification.count({
        where: { userId: adminId, title: '🎓 تفعيل حساب طالب جامعي' },
      }),
    ).toBe(1);
    await http()
      .get('/api/student-verification/admin/verified')
      .set(auth(studentToken))
      .expect(403);
    await http().get('/api/student-verification/admin/verified').expect(401);
    await http()
      .get('/api/student-verification/admin/verified?page=0')
      .set(auth(adminToken))
      .expect(400);
  });

  it('رمز خاطئ يُردّ برسالة عامّة لا تكشف شيئاً', async () => {
    const res = await http()
      .post('/api/student-verification/verify-otp')
      .set(auth(studentToken))
      .send({ code: '000000' })
      .expect(400);
    expect(JSON.stringify(res.body)).toContain('غير صحيح أو منتهي الصلاحية');
  });

  it('⛔ بريد جامعي واحد لكل حساب — الحساب الثاني لا يوثَّق به', async () => {
    // بدون هذا يصير خصم الطالب خصماً عاماً يمرّره صاحب البريد لأصدقائه.
    const otherToken = await registerAndVerify(http, codes, other);

    const before = codes.get(UNI_EMAIL);
    const res = await http()
      .post('/api/student-verification/request-otp')
      .set(auth(otherToken))
      .send({ universityEmail: UNI_EMAIL })
      .expect(200);

    // الردّ يبدو ناجحاً عمداً — الفرق كان سيكشف من سجّل في المنصة.
    expect(unwrap<{ supported: boolean }>(res.body).supported).toBe(true);
    // لكن لا رمز جديد أُرسل فعلاً
    expect(codes.get(UNI_EMAIL)).toBe(before);

    const otherUser = await prisma.user.findUniqueOrThrow({
      where: { email: other.email },
      select: { studentVerifiedAt: true },
    });
    expect(otherUser.studentVerifiedAt).toBeNull();
  });

  it('يسجّل كل محاولة تحقق في سجلّ التدقيق', async () => {
    const audits = await prisma.studentVerificationAudit.count({
      where: { userId: studentId },
    });
    expect(audits).toBeGreaterThan(0);
  });

  // ─────────────────── الخصم: المعروض هو المحاسَب ───────────────────

  it('بعد التوثيق: التسعيرة تحمل خصم ٢٠٪', async () => {
    const res = await http()
      .post('/api/payments/quote')
      .set(auth(studentToken))
      .send({ courseId })
      .expect(200);
    const quote = unwrap<{
      listPrice: number;
      studentDiscount: number;
      total: number;
    }>(res.body);

    expect(quote.listPrice).toBe(LIST_PRICE);
    expect(quote.studentDiscount).toBe(80);
    expect(quote.total).toBe(320);
  });

  it('⛔ المبلغ المسجَّل على الدفعة يطابق التسعيرة بالضبط', async () => {
    // هذا هو الاختبار الذي يمنع «سعر معروض ≠ سعر محاسَب».
    const quoteRes = await http()
      .post('/api/payments/quote')
      .set(auth(studentToken))
      .send({ courseId })
      .expect(200);
    const quoted = unwrap<{ total: number }>(quoteRes.body).total;

    const payRes = await http()
      .post('/api/payments/course')
      .set(auth(studentToken))
      .send({ courseId })
      .expect(201);
    const paymentId = unwrap<{ payment: { id: string } }>(payRes.body).payment
      .id;

    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: paymentId },
    });
    expect(Number(payment.amount)).toBe(quoted);
    expect(Number(payment.originalAmount)).toBe(LIST_PRICE);
    expect(Number(payment.studentDiscountAmount)).toBe(80);
    expect(Number(payment.studentDiscountPctSnapshot)).toBe(20);
    // خصم الكوبون منفصل ولم يُحشر فيه خصم الطالب
    expect(payment.discountAmount).toBeNull();
    // حصّة المرشد على المبلغ النهائي — قرار منتَج صريح
    expect(Number(payment.mentorShareAmount)).toBe(128);
  });

  it('انتهاء صلاحية التوثيق يُلغي الخصم بلا أي إجراء', async () => {
    // الطالب يتخرّج، والخصم الدائم لغير المستحق لا يُكتشف لاحقاً.
    await prisma.user.update({
      where: { id: studentId },
      data: { studentVerifiedUntil: new Date(Date.now() - 86_400_000) },
    });

    const res = await http()
      .post('/api/payments/quote')
      .set(auth(studentToken))
      .send({ courseId })
      .expect(200);
    expect(unwrap<{ total: number }>(res.body).total).toBe(LIST_PRICE);

    // إعادته لبقيّة الاختبارات
    await prisma.user.update({
      where: { id: studentId },
      data: { studentVerifiedUntil: new Date(Date.now() + 86_400_000) },
    });
  });

  it('الطالب لا يبلغ مسارات إدارة التوثيق', async () => {
    await http()
      .get('/api/student-verification/admin/requests')
      .set(auth(studentToken))
      .expect(403);
    await http()
      .post('/api/student-verification/admin/universities')
      .set(auth(studentToken))
      .send({
        name: 'جامعة وهمية',
        slug: 'fake',
        acceptedDomains: ['fake.com'],
      })
      .expect(403);
  });

  it('لا مسار يمنح المستخدم خصماً لنفسه', async () => {
    // الخصم يُحسب في التسعير على الخادم؛ لا نقطة نهاية تكتبه.
    await http()
      .post('/api/student-verification/verify')
      .set(auth(studentToken))
      .send({ verified: true })
      .expect(404);
  });
  it('lists expired verifications with pagination and excludes deleted accounts', async () => {
    const now = Date.now();
    const data = {
      fullName: 'expired fixture',
      status: 'ACTIVE' as const,
      studentVerifiedAt: new Date(now - 86400_000),
      studentVerifiedUntil: new Date(now - 1000),
      studentVerificationMethod: 'MANUAL_PROOF' as const,
    };
    const expired = await prisma.user.create({
      data: { ...data, email: 'expired-fixture@ops.test' },
    });
    await prisma.user.create({
      data: {
        ...data,
        email: 'expired-deleted@ops.test',
        deletedAt: new Date(),
      },
    });
    const response = await http()
      .get('/api/student-verification/admin/verified')
      .query({
        status: 'expired',
        method: 'MANUAL_PROOF',
        q: 'expired',
        pageSize: 1,
      })
      .set(auth(adminToken))
      .expect(200);
    const result = unwrap<{
      total: number;
      totalPages: number;
      items: { id: string; verified: boolean }[];
    }>(response.body);
    expect(result.total).toBe(1);
    expect(result.totalPages).toBe(1);
    expect(result.items[0]).toMatchObject({ id: expired.id, verified: false });
  });

  /**
   * الإثبات اليدوي من أوّله لآخره: الطالب يرفع وثيقته مع الطلب، والأدمن يراها
   * عبر مسارٍ خاص. الوثيقة لا تمرّ بالتخزين العام إطلاقاً.
   */
  describe('الإثبات اليدوي — وثيقة خاصة', () => {
    const PNG = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03,
    ]);
    const proofStudent = {
      fullName: 'طالب بإثبات يدوي',
      email: 'proof-student@ops.test',
      password: 'ProofPass123',
    };
    let proofToken: string;
    let requestId: string;

    beforeAll(async () => {
      proofToken = await registerAndVerify(http, codes, proofStudent);
    });

    it('يرفض ملفاً ليس صورة ولا PDF وإن ادّعى أنه PNG', async () => {
      await http()
        .post('/api/student-verification/proof')
        .set(auth(proofToken))
        .attach('proof', Buffer.from('<svg onload="alert(1)"></svg>'), {
          filename: 'card.png',
          contentType: 'image/png',
        })
        .expect(400);
    });

    it('يرفض الطلب بلا وثيقة (الرابط الخارجي لم يعد مقبولاً)', async () => {
      await http()
        .post('/api/student-verification/proof')
        .set(auth(proofToken))
        .send({ proofUrl: 'https://evil.example/card.png' })
        .expect(400);
    });

    it('الطالب يرفع وثيقته مع الطلب فيصل طابور الأدمن', async () => {
      const res = await http()
        .post('/api/student-verification/proof')
        .set(auth(proofToken))
        .field('universityName', 'جامعة غير مسجّلة')
        .attach('proof', PNG, { filename: 'card.png', contentType: 'image/png' })
        .expect(200);
      const created = unwrap<{ id: string; proofUrl: string | null }>(res.body);
      requestId = created.id;
      expect(created.proofUrl).toBeNull();
      // ردّ الطالب بلا الوثيقة نفسها.
      expect(created).not.toHaveProperty('file');

      const status = unwrap<{ pendingProof: { id: string } | null }>(
        (await http().get('/api/student-verification/me').set(auth(proofToken)).expect(200)).body,
      );
      expect(status.pendingProof?.id).toBe(requestId);

      const queue = unwrap<Array<{ id: string; file: { contentType: string } | null }>>(
        (await http()
          .get('/api/student-verification/admin/requests?status=PENDING')
          .set(auth(adminToken))
          .expect(200)).body,
      );
      const row = queue.find((item) => item.id === requestId);
      expect(row?.file).toEqual({ contentType: 'image/png' });
      // القائمة لا تحمل بايتات الوثيقة.
      expect(JSON.stringify(queue)).not.toContain('"data"');
    });

    it('الأدمن يفتح الوثيقة كما رُفعت، بلا كاش', async () => {
      const res = await http()
        .get(`/api/student-verification/admin/requests/${requestId}/proof`)
        .set(auth(adminToken))
        .buffer(true)
        .parse((response, done) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(res.headers['content-type']).toContain('image/png');
      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(res.headers['content-security-policy']).toContain('sandbox');
      expect(Buffer.compare(res.body as Buffer, PNG)).toBe(0);
    });

    it('الطالب نفسه ولا غيره يفتح الوثيقة عبر مسار الأدمن', async () => {
      await http()
        .get(`/api/student-verification/admin/requests/${requestId}/proof`)
        .set(auth(proofToken))
        .expect(403);
      await http()
        .get(`/api/student-verification/admin/requests/${requestId}/proof`)
        .expect(401);
    });

    it('الأدمن يقبل الطلب فيُوثَّق الحساب', async () => {
      await http()
        .patch(`/api/student-verification/admin/requests/${requestId}`)
        .set(auth(adminToken))
        .send({ approve: true })
        .expect(200);
      const status = unwrap<{ verified: boolean }>(
        (await http().get('/api/student-verification/me').set(auth(proofToken)).expect(200)).body,
      );
      expect(status.verified).toBe(true);
    });
  });
});
