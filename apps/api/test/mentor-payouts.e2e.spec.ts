import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
} from './e2e-setup';
import { ReportsService } from '../src/modules/reports/reports.service';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * مستحقات المرشدين الشهرية على PostgreSQL حقيقي: حدّا الشهر بتوقيت الرياض،
 * واستبعاد المستردّ والمعلّق والاشتراكات، وتجميع «المنصة» لما لا مرشد له.
 */
const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('مستحقات المرشدين الشهرية (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let reports: ReportsService;
  let mentorId = '';
  let otherId = '';

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    const created = await createTestApp();
    app = created.app;
    prisma = created.prisma;
    reports = app.get(ReportsService);

    const user = (email: string, fullName: string, role: 'MENTOR' | 'STUDENT') =>
      prisma.user.create({ data: { email, passwordHash: 'x', fullName, role } });
    const mentor = await user('payout-mentor@etra.test', 'سارة المرشدة', 'MENTOR');
    const other = await user('payout-other@etra.test', 'خالد المرشد', 'MENTOR');
    const buyer = await user('payout-buyer@etra.test', 'مشترٍ', 'STUDENT');
    mentorId = mentor.id;
    otherId = other.id;
    const course = await prisma.course.create({
      data: { slug: 'payout-c1', title: 'معسكر', kind: 'BOOTCAMP', status: 'PUBLISHED', price: 100 },
    });

    const pay = (data: {
      earningMentorId: string | null;
      amount: number;
      share: number | null;
      paidAt: string | null;
      status?: 'PAID' | 'REFUNDED' | 'PENDING';
      type?: 'ONE_TIME' | 'SUBSCRIPTION';
      withCourse?: boolean;
    }) =>
      prisma.payment.create({
        data: {
          userId: buyer.id,
          type: data.type ?? 'ONE_TIME',
          status: data.status ?? 'PAID',
          amount: data.amount,
          courseId: data.withCourse === false ? null : course.id,
          earningMentorId: data.earningMentorId,
          mentorShareAmount: data.share,
          paidAt: data.paidAt ? new Date(data.paidAt) : null,
        },
      });

    // سارة: آخر لحظة في سبتمبر بالرياض (20:59:59Z) تُحسب لسبتمبر…
    await pay({ earningMentorId: mentor.id, amount: 100, share: 40, paidAt: '2026-09-30T20:59:59.000Z' });
    // …وأول لحظة في أكتوبر بالرياض (21:00:00Z) تُحسب لأكتوبر.
    await pay({ earningMentorId: mentor.id, amount: 250.5, share: 100.2, paidAt: '2026-09-30T21:00:00.000Z' });
    await pay({ earningMentorId: mentor.id, amount: 300, share: 120, paidAt: '2026-10-15T10:00:00.000Z' });
    // خالد: أكتوبر فقط.
    await pay({ earningMentorId: other.id, amount: 80, share: 32, paidAt: '2026-10-20T08:00:00.000Z' });
    // «المنصة»: بلا مرشد.
    await pay({ earningMentorId: null, amount: 60, share: null, paidAt: '2026-10-21T08:00:00.000Z' });
    // لا تدخل: مستردّة، معلّقة، اشتراك، وبلا دورة.
    await pay({ earningMentorId: mentor.id, amount: 999, share: 400, paidAt: '2026-10-10T08:00:00.000Z', status: 'REFUNDED' });
    await pay({ earningMentorId: mentor.id, amount: 999, share: 400, paidAt: null, status: 'PENDING' });
    await pay({ earningMentorId: mentor.id, amount: 999, share: 400, paidAt: '2026-10-11T08:00:00.000Z', type: 'SUBSCRIPTION' });
    await pay({ earningMentorId: mentor.id, amount: 999, share: 400, paidAt: '2026-10-12T08:00:00.000Z', withCourse: false });
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('splits months at Riyadh midnight and reports lifetime totals beside the month', async () => {
    const october = await reports.mentorPayouts({ month: '2026-10' });
    const sara = october.items.find((row) => row.mentorId === mentorId)!;

    expect(sara).toMatchObject({
      name: 'سارة المرشدة',
      monthSales: 2,
      monthRevenue: 550.5,
      monthShare: 220.2,
      totalSales: 3,
      totalRevenue: 650.5,
      totalShare: 260.2,
    });
    expect(october.firstMonth).toBe('2026-09');
    expect(october.items.map((row) => row.name)).toEqual(['سارة المرشدة', 'خالد المرشد', 'المنصة']);
    expect(october.totals.monthShare).toBe(252.2);

    const september = await reports.mentorPayouts({ month: '2026-09' });
    expect(september.items.find((row) => row.mentorId === mentorId)).toMatchObject({
      monthSales: 1,
      monthShare: 40,
      totalShare: 260.2,
    });
    // خالد بلا مبيعات في سبتمبر لكن إجماليه يظهر.
    expect(september.items.find((row) => row.mentorId === otherId)).toMatchObject({
      monthSales: 0,
      monthShare: 0,
      totalShare: 32,
    });
  });

  it('returns a mentor month-by-month history, newest first', async () => {
    const history = await reports.mentorMonthlyHistory(mentorId);
    expect(history.months).toEqual([
      { month: '2026-10', sales: 2, revenue: 550.5, share: 220.2 },
      { month: '2026-09', sales: 1, revenue: 100, share: 40 },
    ]);
    expect(history.totals).toEqual({ sales: 3, revenue: 650.5, share: 260.2 });
  });

  it('lists who bought from a mentor, when, and flags refunds without counting them', async () => {
    const october = await reports.mentorSales(mentorId, { month: '2026-10', page: 1, pageSize: 25 });
    expect(october.mentor?.fullName).toBe('سارة المرشدة');
    // مدفوعتان في أكتوبر الرياض + مستردّة واحدة ظاهرة بحالتها؛ الاشتراك وبلا دورة خارج السجل.
    expect(october.rows.map((row) => row.status)).toEqual(['PAID', 'REFUNDED', 'PAID']);
    expect(october.rows[0]).toMatchObject({ studentName: 'مشترٍ', studentEmail: 'payout-buyer@etra.test', courseTitle: 'معسكر', amount: 300, share: 120 });
    expect(october.rows.at(-1)!.paidAt).toBe('2026-09-30T21:00:00.000Z');
    expect(october.summary).toMatchObject({ sales: 2, revenue: 550.5, share: 220.2, platformShare: 330.3, refundedCount: 1, refundedAmount: 999, refundedShare: 400 });
    expect(october.courses).toEqual([{ courseId: expect.any(String), title: 'معسكر', sales: 2, revenue: 550.5, share: 220.2 }]);

    const lifetime = await reports.mentorSales(mentorId, { page: 1, pageSize: 2 });
    expect(lifetime.summary).toMatchObject({ sales: 3, share: 260.2 });
    expect(lifetime.total).toBe(4);
    expect(lifetime.totalPages).toBe(2);
    const second = await reports.mentorSales(mentorId, { page: 2, pageSize: 2 });
    expect(new Set([...lifetime.rows, ...second.rows].map((row) => row.id)).size).toBe(4);
  });

  it('reports a month nobody sold in as empty rows, not an error', async () => {
    const report = await reports.mentorPayouts({ month: '2025-01' });
    expect(report.items.every((row) => row.monthShare === 0 && row.monthSales === 0)).toBe(true);
    expect(report.totals.monthShare).toBe(0);
  });
});
