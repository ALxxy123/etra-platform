import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { PAYMENT_PROVIDER, type IPaymentProvider } from '../src/modules/payments/providers/payment-provider.interface';
import { StudentWalletReportsService } from '../src/modules/student-wallet/student-wallet-reports.service';
import { StudentWalletService } from '../src/modules/student-wallet/student-wallet.service';
import { applyTestEnv, captureOtpCodes, createTestApp, hasTestDatabase, registerAndVerify, resetTestSchema } from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;

/** Reports foundation: every figure must equal what the ledger says. */
describeE2E('wallet reports foundation (database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let wallet: StudentWalletService;
  let reports: StudentWalletReportsService;
  let studentToken = '';
  const students: string[] = [];

  // Wallet requesters and approvers are staff; only ADMIN holds wallet permissions.
  const staff = async () => prisma.user.update({ where: { id: (await user()).id }, data: { role: 'ADMIN' } });
  const user = () => prisma.user.create({ data: { email: `${randomUUID()}@reports.test`, fullName: 'Reports student', status: 'ACTIVE' } });
  const setting = (key: string, value: unknown) => prisma.setting.upsert({
    where: { key }, create: { key, value: value as never, group: 'studentWallet' }, update: { value: value as never },
  });
  const grant = async (userId: string, amountMinor: string, kind: 'GIFT' | 'COMPETITION' | 'COMPENSATION') => {
    const [requester, approver] = await Promise.all([staff(), staff()]);
    const adjustment = await wallet.requestAdjustment(requester.id, randomUUID(), {
      userId, amountMinor, direction: 'CREDIT', category: kind === 'COMPENSATION' ? 'COMPENSATION' : 'PROMOTIONAL', kind, reason: 'Reports fixture', reference: randomUUID(),
    });
    await wallet.approveAdjustment(approver.id, adjustment.id);
  };

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    wallet = app.get(StudentWalletService);
    reports = app.get(StudentWalletReportsService);
    const provider = app.get<IPaymentProvider>(PAYMENT_PROVIDER);
    vi.spyOn(provider, 'createPayment').mockImplementation(async () => {
      const id = randomUUID();
      return { providerPaymentId: id, paymentUrl: `https://provider.test/${id}` };
    });
    for (const flag of ['visible', 'creditsEnabled', 'spendEnabled', 'cashbackEnabled', 'mixedSpendEnabled', 'providerFinalityVerified']) await setting(`studentWallet.${flag}`, true);
    await setting('studentWallet.allowlist', []);
    const codes = await captureOtpCodes(app);
    studentToken = await registerAndVerify(() => request(app.getHttpServer()), codes, { email: `${randomUUID()}@reports.test`, fullName: 'Reports HTTP', password: 'ReportsPass123' });

    // Fixture: two gifts, one competition prize, one compensation, a purchase, a pending cashback and an open mixed hold.
    const [a, b, c] = await Promise.all([user(), user(), user()]);
    students.push(a.id, b.id, c.id);
    await grant(a.id, '10000', 'GIFT');
    await grant(b.id, '5000', 'COMPETITION');
    await grant(c.id, '30000', 'COMPENSATION');
    await grant(c.id, '2000', 'GIFT');
    await wallet.spend({ userId: a.id, amountMinor: '4000', sourceId: randomUUID(), businessKey: randomUUID() });
    await wallet.awardCashback({ userId: b.id, sourceId: randomUUID(), businessKey: randomUUID(), eligibleExternalMinor: '1000', rateBps: 10_000, availableAt: new Date(Date.now() + 86_400_000) });
    const camp = await prisma.course.create({ data: { title: 'Reports camp', slug: `reports-${randomUUID()}`, price: 400, isFree: false, status: 'PUBLISHED', deliveryMode: 'RECORDED' } });
    const { payment } = await app.get(PaymentsService).createCoursePayment(c.id, { courseId: camp.id, useWallet: true, expectedTotalMinor: '40000' } as never, null, `reports-${randomUUID()}`);
    const order = await prisma.studentWalletOrder.findUniqueOrThrow({ where: { paymentId: payment.id } });
    const hold = await wallet.reserve({ userId: c.id, amountMinor: order.walletMinor,
      sourceId: order.id, businessKey: `order:${order.id}:reserve` });
    await prisma.studentWalletOrder.update({ where: { id: order.id }, data: { holdId: hold.holdId, status: 'RESERVED' } });
  }, 180_000);

  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); });

  it('liabilities equal the sum of every wallet summary, split by bucket and category', async () => {
    const liabilities = await reports.liabilities();
    const summaries = await Promise.all(students.map(id => wallet.getSummary(id, true)));
    const total = (key: 'availableMinor' | 'reservedMinor' | 'pendingMinor') => summaries.reduce((sum, item) => sum + BigInt(item[key]), 0n).toString();
    expect(liabilities.totals).toEqual({
      availableMinor: total('availableMinor'), reservedMinor: total('reservedMinor'), pendingMinor: total('pendingMinor'),
      totalMinor: (BigInt(total('availableMinor')) + BigInt(total('reservedMinor')) + BigInt(total('pendingMinor'))).toString(),
    });
    // a: 100 − 40 = 60 available; b: 50 available + 10 pending; c: all 320 reserved for a 400 order (80 by card).
    expect(liabilities.totals).toMatchObject({ availableMinor: '11000', reservedMinor: '32000', pendingMinor: '1000' });
    expect(liabilities.byCategory.find(row => row.category === 'COMPENSATION')).toMatchObject({ reservedMinor: '30000' });
    expect(liabilities.walletsWithBalance).toBe(3);
    expect(liabilities.unresolvedHolds).toEqual({ count: 1, amountMinor: '32000' });
  });

  it('period activity is the sum of journals by type, with admin credits grouped by kind', async () => {
    const activity = await reports.activity();
    expect(activity).toMatchObject({ adminCreditsMinor: '47000', spentMinor: '4000', cashbackGrantedMinor: '1000', adminDebitsMinor: '0' });
    const byKind = Object.fromEntries(activity.adminAdjustments.map(row => [row.kind, row.amountMinor]));
    expect(byKind).toEqual({ GIFT: '12000', COMPETITION: '5000', COMPENSATION: '30000' });
    await expect(reports.activity('2026-01-01T00:00:00Z', '2025-01-01T00:00:00Z')).rejects.toThrow('INVALID_PERIOD');
  });

  it('the ledger reconciles, and a planted inconsistency is reported, not hidden', async () => {
    const clean = await reports.reconciliation();
    expect(clean.ledgerIntact).toBe(true);
    expect(clean.checks.find(item => item.key === 'PROJECTION_DRIFT')).toMatchObject({ count: 0 });

    // A wallet order marked PAID-funded at the payment but never funded in the ledger.
    const order = await prisma.studentWalletOrder.findFirstOrThrow({ where: { status: 'RESERVED' } });
    await prisma.payment.update({ where: { id: order.paymentId! }, data: { status: 'PAID' } });
    const broken = await reports.reconciliation();
    expect(broken.ledgerIntact).toBe(false);
    expect(broken.checks.find(item => item.key === 'PAID_WITHOUT_FUNDING')).toMatchObject({ count: 1, sample: [order.paymentId] });
    expect(broken.checks.find(item => item.key === 'HOLD_ON_SETTLED_PAYMENT')).toMatchObject({ count: 1 });
    await prisma.payment.update({ where: { id: order.paymentId! }, data: { status: 'PENDING' } });
  });

  it('reports are closed to students', async () => {
    for (const path of ['liabilities', 'activity', 'reconciliation'])
      await request(app.getHttpServer()).get(`/api/student-wallet/admin/reports/${path}`).set('Authorization', `Bearer ${studentToken}`).expect(403);
    await request(app.getHttpServer()).get('/api/student-wallet/admin/holds').set('Authorization', `Bearer ${studentToken}`).expect(403);
  });
});
