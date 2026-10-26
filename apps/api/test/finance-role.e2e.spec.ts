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
  unwrap,
} from './e2e-setup';
import { AccessGrantsService } from '../src/modules/access-grants/access-grants.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { EnrollmentsService } from '../src/modules/enrollments/enrollments.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * دور المالية والمسارين الماليين الجديدين، على قاعدة حقيقية وتطبيق Nest
 * حقيقي — لا بوابة تُنادى في أيٍّ منهما.
 *
 * ما يقيسه هذا الملف هو **الأثر المالي**، لا رموز الاستجابة وحدها: هل دخل
 * المبلغ الإيرادات؟ هل استلم المرشد حصّته؟ هل فُتح المحتوى؟ — لأن مساراً
 * يردّ ٢٠١ وهو لا يفعل شيئاً من ذلك يمرّ في اختبارٍ يفحص الرمز وحده.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn(
    '[e2e] TEST_DATABASE_URL غير مضبوط — تُخطّى اختبارات دور المالية.',
  );
}

describeE2E('دور المالية والمقاعد الممنوحة (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;

  const admin = {
    fullName: 'مالك المنصة',
    email: 'fin-owner@etra.test',
    password: 'OwnerPass123',
  };
  const finance = {
    fullName: 'محاسب المنصة',
    email: 'fin-accountant@etra.test',
    password: 'FinancePass123',
  };
  const buyer = {
    fullName: 'طالب محوِّل',
    email: 'fin-buyer@etra.test',
    password: 'BuyerPass123',
  };
  const winner = {
    fullName: 'فائز المسابقة',
    email: 'fin-winner@etra.test',
    password: 'WinnerPass123',
  };

  let adminToken = '';
  let financeToken = '';
  let adminId = '';
  let financeId = '';
  let buyerId = '';
  let buyerToken = '';
  let winnerId = '';
  let courseId = '';

  const authAdmin = () => ({ Authorization: `Bearer ${adminToken}` });
  const authFinance = () => ({ Authorization: `Bearer ${financeToken}` });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());

    const codes = await captureOtpCodes(app);

    const bootstrap = await http()
      .post('/api/auth/bootstrap-admin')
      .send({ ...admin, token: BOOTSTRAP_TOKEN })
      .expect(201);
    adminToken = unwrap<{ accessToken: string }>(bootstrap.body).accessToken;
    adminId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: admin.email },
        select: { id: true },
      })
    ).id;

    // المحاسب: يُسجَّل طالباً ثم يُرقّى. الرمز أُصدر قبل الترقية ويُستعمل
    // بعدها عمداً — `JwtStrategy` يقرأ الدور من القاعدة في كل طلب، فالترقية
    // تسري فوراً بلا إعادة دخول.
    financeToken = await registerAndVerify(http, codes, finance);
    financeId = (
      await prisma.user.update({
        where: { email: finance.email },
        data: { role: 'FINANCE' },
        select: { id: true },
      })
    ).id;

    buyerToken = await registerAndVerify(http, codes, buyer);
    buyerId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: buyer.email },
        select: { id: true },
      })
    ).id;

    await registerAndVerify(http, codes, winner);
    winnerId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: winner.email },
        select: { id: true },
      })
    ).id;

    // المرشد مُسنَد: بلا إسناد تُنتج الدفعة حصّةً `null` فلا يقيس الاختبار
    // انقسام الإيراد أصلاً.
    const course = await http()
      .post('/api/courses')
      .set(authAdmin())
      .send({
        title: 'معسكر المالية',
        slug: 'finance-e2e-camp',
        price: 330,
        isFree: false,
        status: 'PUBLISHED',
        mentorId: adminId,
      })
      .expect(201);
    courseId = unwrap<{ id: string }>(course.body).id;
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  // ─────────────────────── حدود صلاحية المالية ───────────────────────

  it('⛔ المالية لا تسجّل دفعة لنفسها', async () => {
    await http()
      .post('/api/payments/admin/manual')
      .set(authFinance())
      .send({
        studentId: financeId,
        courseId,
        amount: 330,
        reference: 'TRF-SELF-1',
        transferredAt: '2026-09-01',
      })
      .expect(400);

    expect(
      await prisma.payment.count({ where: { offlineReference: 'TRF-SELF-1' } }),
    ).toBe(0);
  });

  it('⛔ المالية لا تمنح مقعداً مجانياً', async () => {
    await http()
      .post('/api/access-grants/admin')
      .set(authFinance())
      .send({ studentId: winnerId, courseId, reason: 'محاولة' })
      .expect(403);
  });

  it('⛔ المالية لا تدير المستخدمين ولا المحتوى', async () => {
    await http().get('/api/users').set(authFinance()).expect(403);
    await http()
      .post('/api/courses')
      .set(authFinance())
      .send({ title: 'محاولة', slug: 'nope', price: 1 })
      .expect(403);
  });

  // ─────────────────────── التحويل البنكي ───────────────────────

  it('التحويل البنكي يفتح المحتوى ويقيّد الحصة ويدخل الإيرادات', async () => {
    await http()
      .post('/api/payments/admin/manual')
      .set(authFinance())
      .send({
        studentId: buyerId,
        courseId,
        amount: 330,
        reference: 'TRF-2026-0001',
        transferredAt: '2026-09-01',
        note: 'حوالة الراجحي',
      })
      .expect(201);

    // ١. وصولٌ حقيقي — لا رمز استجابة وحده
    const enrollment = await prisma.enrollment.findFirst({
      where: { studentId: buyerId, courseId, status: 'ACTIVE' },
    });
    expect(enrollment, 'لم يُفتح المحتوى للطالب').not.toBeNull();

    // ٢. الدفعة PAID بمزوّد OFFLINE — فتدخل الإيرادات (status=PAID + paidAt)
    const payment = await prisma.payment.findFirstOrThrow({
      where: { offlineReference: 'TRF-2026-0001' },
    });
    expect(payment.status).toBe('PAID');
    expect(payment.provider).toBe('OFFLINE');
    expect(payment.paidAt).not.toBeNull();
    expect(payment.offlineTransferredAt).not.toBeNull();

    // ٣. المرشد استلم حصّته — `referenceId` هو معرّف الدفعة في دفتر المحفظة
    const share = await prisma.walletTransaction.findFirst({
      where: { referenceId: payment.id, type: 'CREDIT' },
    });
    expect(share, 'لم تُقيَّد حصة المرشد').not.toBeNull();
    // ٥٠٪ من ٣٣٠ — النسبة الافتراضية، واللقطة محفوظة على الدفعة نفسها
    expect(Number(payment.mentorShareAmount ?? 0)).toBeGreaterThan(0);

    // ٤. سطر التدقيق باسم المنفّذ
    const audit = await prisma.manualPaymentAudit.findFirst({
      where: { paymentId: payment.id },
    });
    expect(audit?.reference).toBe('TRF-2026-0001');
    expect(audit?.actorId).toBe(financeId);
  });

  it('⛔ رقم المرجع المكرّر يُرفض — الفهرس الفريد يمنع القيد المزدوج', async () => {
    await http()
      .post('/api/payments/admin/manual')
      .set(authFinance())
      .send({
        studentId: winnerId,
        courseId,
        amount: 330,
        reference: 'TRF-2026-0001',
        transferredAt: '2026-09-01',
      })
      .expect(409);
  });

  it('⛔ المالية لا تسترد بتجاوز الضوابط', async () => {
    const payment = await prisma.payment.findFirstOrThrow({
      where: { offlineReference: 'TRF-2026-0001' },
    });

    await http()
      .post(`/api/payments/admin/${payment.id}/refund`)
      .set(authFinance())
      .send({ reason: 'OTHER', note: 'محاولة تجاوز', override: true })
      .expect(403);

    const after = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(after.status, 'رُدَّت الدفعة رغم رفض التجاوز').toBe('PAID');
  });

  // ─────────────────────── المقعد الممنوح ───────────────────────

  it('المنحة تفتح المحتوى ولا تُنشئ دفعة ولا حصة مرشد', async () => {
    const paymentsBefore = await prisma.payment.count();
    const walletBefore = await prisma.walletTransaction.count();

    await http()
      .post('/api/access-grants/admin')
      .set(authAdmin())
      .send({
        studentId: winnerId,
        courseId,
        reason: 'فائز مسابقة رمضان',
      })
      .expect(201);

    // ١. وصولٌ حقيقي بلا دفع
    const enrollment = await prisma.enrollment.findFirst({
      where: { studentId: winnerId, courseId, status: 'ACTIVE' },
    });
    expect(enrollment, 'لم يُفتح المعسكر للفائز').not.toBeNull();

    // ٢. **لا دفعة ولا حصة** — جوهر القرار المعتمد
    expect(await prisma.payment.count(), 'أُنشئت دفعة للمنحة').toBe(
      paymentsBefore,
    );
    expect(
      await prisma.walletTransaction.count(),
      'قُيّدت حصة مرشد عن منحة',
    ).toBe(walletBefore);

    // ٣. القيمة التقديرية محفوظة لقطةً
    const grant = await prisma.accessGrant.findFirstOrThrow({
      where: { studentId: winnerId, courseId },
    });
    expect(Number(grant.listPriceSnapshot)).toBe(330);
    expect(grant.grantedById).toBe(adminId);
  });

  it('المنحة لا تظهر في تقرير الإيرادات، وتظهر في دفترها', async () => {
    // الإيرادات تفلتر status='PAID' وما من دفعة أصلاً — الدليل: الإجمالي
    // يساوي التحويل البنكي وحده (٣٣٠) لا ٦٦٠.
    const paidTotal = await prisma.payment.aggregate({
      _sum: { amount: true },
      where: { status: 'PAID' },
    });
    expect(Number(paidTotal._sum.amount ?? 0)).toBe(330);

    const ledger = unwrap<{ total: number; totalValue: number }>(
      (
        await http()
          .get('/api/access-grants/admin')
          .set(authAdmin())
          .expect(200)
      ).body,
    );
    expect(ledger.total).toBe(1);
    expect(ledger.totalValue).toBe(330);
  });

  it('المالية ترى دفتر المنح ولو لم تكن تمنح', async () => {
    // وصولٌ لا يفسّره قيدٌ في دفاترها هو بالضبط ما يجب ألّا يُخفى عنها.
    await http().get('/api/access-grants/admin').set(authFinance()).expect(200);
  });

  it('المالية ترى مستحقات المرشدين الشهرية، والطالب لا يراها', async () => {
    const payouts = unwrap<{ month: string; items: unknown[]; totals: { monthShare: number } }>(
      (
        await http()
          .get('/api/reports/admin/mentors/payouts?month=2026-10')
          .set(authFinance())
          .expect(200)
      ).body,
    );
    expect(payouts.month).toBe('2026-10');
    expect(Array.isArray(payouts.items)).toBe(true);

    await http()
      .get('/api/reports/admin/mentors/payouts?month=2026-10')
      .set({ Authorization: `Bearer ${buyerToken}` })
      .expect(403);
    await http().get('/api/reports/admin/mentors/payouts?month=2026-13').set(authFinance()).expect(400);
    await http().get('/api/reports/admin/mentors/not-a-uuid/monthly').set(authFinance()).expect(400);
    await http().get('/api/reports/admin/mentors/00000000-0000-4000-8000-000000000000/sales?month=2026-10').set(authFinance()).expect(200);
    await http()
      .get('/api/reports/admin/mentors/00000000-0000-4000-8000-000000000000/sales')
      .set({ Authorization: `Bearer ${buyerToken}` })
      .expect(403);
    await http().get('/api/reports/admin/mentors/00000000-0000-4000-8000-000000000000/sales?pageSize=500').set(authFinance()).expect(400);
  });

  // ─────────────────────── استرداد التحويل البنكي ───────────────────────

  it('⛔ استرداد دفعة OFFLINE بلا مرجع عكسي يُرفض', async () => {
    const payment = await prisma.payment.findFirstOrThrow({
      where: { offlineReference: 'TRF-2026-0001' },
    });

    await http()
      .post(`/api/payments/admin/${payment.id}/refund`)
      .set(authAdmin())
      .send({ reason: 'REQUESTED_BY_CUSTOMER' })
      .expect(400);
  });

  it('استرداد دفعة OFFLINE بمرجع عكسي يسحب الوصول بلا نداء بوابة', async () => {
    const payment = await prisma.payment.findFirstOrThrow({
      where: { offlineReference: 'TRF-2026-0001' },
    });

    await http()
      .post(`/api/payments/admin/${payment.id}/refund`)
      .set(authAdmin())
      .send({
        reason: 'REQUESTED_BY_CUSTOMER',
        reverseReference: 'TRF-REV-0001',
      })
      .expect(201);

    const after = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(after.status).toBe('REFUNDED');

    // لا مسار يستردّ المال ويُبقي الوصول
    const enrollment = await prisma.enrollment.findFirst({
      where: { studentId: buyerId, courseId, status: 'ACTIVE' },
    });
    expect(enrollment, 'بقي الوصول بعد الاسترداد').toBeNull();

    // والمرجع العكسي في الدفتر
    const audit = await prisma.paymentRefundAudit.findFirst({
      where: { paymentId: payment.id },
    });
    expect(audit?.note ?? '').toContain('TRF-REV-0001');
  });
  it('finance lookups expose only the fields needed for selection', async () => {
    const rows = unwrap<Array<{ id: string; label: string }>>((await http()
      .get('/api/payments/admin/manual/options?kind=students&q=fin-buyer')
      .set(authFinance()).expect(200)).body);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]).sort()).toEqual(['id', 'label']);
    await http().get('/api/payments/admin/manual/options?kind=students')
      .set({ Authorization: `Bearer ${buyerToken}` }).expect(403);
  });

  it('rolls back the enrollment if the grant audit cannot be saved', async () => {
    // buyer has been refunded above. A nonexistent actor causes a real FK failure.
    await expect(app.get(AccessGrantsService).grant({ studentId: buyerId, courseId, reason: 'Rollback test' },
      '99999999-9999-4999-8999-999999999999')).rejects.toThrow();
    const enrollment = await prisma.enrollment.findUniqueOrThrow({ where: { studentId_courseId: { studentId: buyerId, courseId } } });
    expect(enrollment.status).toBe('CANCELLED');
    expect(await prisma.accessGrant.count({ where: { studentId: buyerId, courseId } })).toBe(0);
  });

  it('a committed grant survives notification failure and resumes without duplicating the ledger', async () => {
    const notifications = app.get(NotificationsService);
    const failure = vi.spyOn(notifications, 'create').mockRejectedValueOnce(new Error('Injected notification outage'));
    const grants = app.get(AccessGrantsService);
    let grant;
    try {
      grant = await grants.grant({ studentId: buyerId, courseId, reason: 'Retry test' }, adminId);
    } finally { failure.mockRestore(); }
    expect((await prisma.accessGrant.findUniqueOrThrow({ where: { id: grant.id } })).syncPending).toBe(true);
    await grants.retryPending();
    expect((await prisma.accessGrant.findUniqueOrThrow({ where: { id: grant.id } })).syncPending).toBe(false);
    expect(await prisma.accessGrant.count({ where: { studentId: buyerId, courseId } })).toBe(1);
  });

  it('resumes a bank transfer after lock failure and protects it from an older grant revocation', async () => {
    const oldGrant = await prisma.accessGrant.findFirstOrThrow({ where: { studentId: buyerId, courseId } });
    await app.get(EnrollmentsService).revokeAccess(buyerId, courseId, 'Administrative withdrawal');
    const payments = app.get(PaymentsService);
    const failure = vi.spyOn(payments, 'settlePayment').mockRejectedValueOnce(new Error('Injected lock outage'));
    try {
      const response = await http().post('/api/payments/admin/manual').set(authFinance()).send({
        studentId: buyerId, courseId, amount: 330, reference: 'TRF-RECOVERY', transferredAt: '2026-09-01', note: 'Recovery evidence',
      }).expect(201);
      expect(unwrap<{ settlementPending: boolean }>(response.body).settlementPending).toBe(true);
    } finally { failure.mockRestore(); }
    const payment = await prisma.payment.findUniqueOrThrow({ where: { offlineReference: 'TRF-RECOVERY' } });
    expect(payment.status).toBe('PAID');
    expect(await prisma.manualPaymentAudit.count({ where: { paymentId: payment.id, note: 'Recovery evidence' } })).toBe(1);
    await payments.retryPendingSettlements();
    await app.get(AccessGrantsService).revoke(oldGrant.id, adminId);
    const enrollment = await prisma.enrollment.findUniqueOrThrow({ where: { studentId_courseId: { studentId: buyerId, courseId } } });
    expect(enrollment.status).toBe('ACTIVE');
    expect(enrollment.activeGrantId).toBeNull();
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).settlementPending).toBe(false);
  });

  it('offline refund evidence is atomic and is not duplicated on retry', async () => {
    const payment = await prisma.payment.findUniqueOrThrow({ where: { offlineReference: 'TRF-RECOVERY' } });
    const input = { reason: 'OTHER' as const, reverseReference: 'REV-RECOVERY' };
    await expect(app.get(PaymentsService).refundByAdmin(payment.id, input,
      '99999999-9999-4999-8999-999999999999')).rejects.toThrow();
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('PAID');
    expect(await prisma.paymentRefundAudit.count({ where: { paymentId: payment.id } })).toBe(0);
    for (let attempt = 0; attempt < 2; attempt++) {
      await http().post(`/api/payments/admin/${payment.id}/refund`).set(authFinance()).send(input).expect(201);
    }
    expect(await prisma.paymentRefundAudit.count({ where: { paymentId: payment.id } })).toBe(1);
  });

  it('concurrent grants create only one ledger entry and one owner', async () => {
    await app.get(EnrollmentsService).revokeAccess(winnerId, courseId, 'Reset access for concurrency test');
    const before = await prisma.accessGrant.count({ where: { studentId: winnerId, courseId } });
    const results = await Promise.allSettled([1, 2].map(() => app.get(AccessGrantsService).grant({
      studentId: winnerId, courseId, reason: 'Concurrent competition prize',
    }, adminId)));
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.accessGrant.count({ where: { studentId: winnerId, courseId } })).toBe(before + 1);
    expect((await prisma.enrollment.findUniqueOrThrow({ where: { studentId_courseId: { studentId: winnerId, courseId } } })).activeGrantId).not.toBeNull();
  });

});
