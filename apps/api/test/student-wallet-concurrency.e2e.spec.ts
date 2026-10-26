import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { PAYMENT_PROVIDER, type IPaymentProvider } from '../src/modules/payments/providers/payment-provider.interface';
import { StudentWalletService } from '../src/modules/student-wallet/student-wallet.service';
import { StudentWalletPolicyService } from '../src/modules/student-wallet/student-wallet-policy.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema } from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;

/**
 * Stress and lock-ordering checks on a real PostgreSQL. Every rejection must be a known
 * business refusal; a deadlock (40P01), serialization failure (P2034) or timeout fails.
 * Invariants are checked from the ledger itself, not from the operations' return values.
 */
describeE2E('student wallet under concurrency (database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let wallet: StudentWalletService;
  let payments: PaymentsService;

  // Wallet requesters and approvers are staff; only ADMIN holds wallet permissions.
  const staff = async () => prisma.user.update({ where: { id: (await user()).id }, data: { role: 'ADMIN' } });
  const user = () => prisma.user.create({ data: { email: `${randomUUID()}@stress.test`, fullName: 'Stress student', status: 'ACTIVE' } });
  const setting = (key: string, value: unknown) => prisma.setting.upsert({
    where: { key }, create: { key, value: value as never, group: 'studentWallet' }, update: { value: value as never },
  });
  const key = () => randomUUID();
  const grant = async (userId: string, amountMinor: string) => {
    const [requester, approver] = await Promise.all([staff(), staff()]);
    const request = await wallet.requestAdjustment(requester.id, key(), {
      userId, amountMinor, direction: 'CREDIT', category: 'PROMOTIONAL', kind: 'GIFT', reason: 'Stress test funding', reference: key(),
    });
    await wallet.approveAdjustment(approver.id, request.id);
  };
  const summary = (userId: string) => wallet.getSummary(userId, true);
  /** Rejections allowed under contention; anything else is a defect. */
  const BUSINESS = /WALLET_BUSY|INSUFFICIENT_AVAILABLE_BALANCE|HOLD_ALREADY_FINAL|REFUND_EXCEEDS_WALLET_FUNDING|DAILY_ADJUSTMENT_LIMIT|DISABLED|CHECKOUT_ALREADY_EXISTS|MIXED_WALLET_DISABLED/;
  const settle = async <T>(work: Promise<T>[]) => {
    const results = await Promise.allSettled(work);
    const unexpected = results.flatMap(result => result.status === 'rejected' && !BUSINESS.test(String((result.reason as Error)?.message))
      ? [String((result.reason as { code?: string })?.code ?? '') + ' ' + String((result.reason as Error)?.message).slice(0, 160)] : []);
    expect(unexpected).toEqual([]);
    return results;
  };
  const ok = (results: PromiseSettledResult<unknown>[]) => results.filter(result => result.status === 'fulfilled').length;
  /** Ledger-level invariants for one wallet. */
  const assertLedger = async (userId: string) => {
    const journals = await prisma.studentWalletJournal.findMany({ where: { wallet: { userId } }, include: { postings: true } });
    for (const journal of journals) expect(journal.postings.reduce((sum, p) => sum + p.creditMinor - p.debitMinor, 0n)).toBe(0n);
    const accounts = await prisma.studentWalletAccount.findMany({ where: { wallet: { userId } } });
    for (const account of accounts) if (account.category !== 'PLATFORM') expect(account.balanceMinor >= 0n).toBe(true);
    expect((await wallet.reconcile(userId)).passed).toBe(true);
  };

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    wallet = app.get(StudentWalletService);
    payments = app.get(PaymentsService);
    const provider = app.get<IPaymentProvider>(PAYMENT_PROVIDER);
    vi.spyOn(provider, 'createPayment').mockImplementation(async () => {
      const id = randomUUID();
      return { providerPaymentId: id, paymentUrl: `https://provider.test/${id}` };
    });
  }, 180_000);

  beforeEach(async () => {
    for (const flag of ['visible', 'creditsEnabled', 'spendEnabled', 'cashbackEnabled', 'mixedSpendEnabled', 'providerFinalityVerified'])
      await setting(`studentWallet.${flag}`, true);
    await setting('studentWallet.allowlist', []);
  });

  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); });

  it('a mixed storm of spends, holds and credits on one wallet keeps every invariant exact', async () => {
    const student = await user();
    await grant(student.id, '50000');
    const spends = Array.from({ length: 30 }, () => ({ userId: student.id, amountMinor: '1000', sourceId: key(), businessKey: key() }));
    const holds = Array.from({ length: 10 }, () => ({ userId: student.id, amountMinor: '1000', sourceId: key(), businessKey: key() }));
    const credits = Array.from({ length: 10 }, () => key());
    const phaseA = await settle<unknown>([
      ...spends.map(command => wallet.spend(command)),
      ...holds.map(command => wallet.reserve(command)),
      ...credits.map(source => wallet.awardCashback({ userId: student.id, sourceId: source, businessKey: source, eligibleExternalMinor: '500', rateBps: 10_000, availableAt: new Date(0) })),
    ]);
    const spent = ok(phaseA.slice(0, 30));
    const held = phaseA.slice(30, 40).flatMap(result => result.status === 'fulfilled' ? [(result.value as { holdId: string }).holdId] : []);
    expect(ok(phaseA.slice(40))).toBe(10);
    // Budget = 500 + 50 SAR of cashback; no combination may exceed it.
    expect((spent + held.length) * 1000).toBeLessThanOrEqual(55_000);
    expect(await summary(student.id)).toMatchObject({
      availableMinor: String(55_000 - (spent + held.length) * 1000), reservedMinor: String(held.length * 1000),
    });
    await assertLedger(student.id);

    // Phase B: race capture against release on every hold, and refund every successful spend twice.
    const spentSources = spends.filter((_, index) => phaseA[index]!.status === 'fulfilled');
    // Two batches, each under the per-student queue depth (64): capacity refusals are tested separately.
    const holdRace = await settle<unknown>(held.flatMap(holdId => [
      wallet.capture({ userId: student.id, holdId, sourceId: key(), businessKey: key() }),
      wallet.release({ userId: student.id, holdId, sourceId: key(), businessKey: key(), finalityConfirmed: true }),
    ]));
    const refundRace = await settle<unknown>(spentSources.flatMap(spend => [0, 1].map(() =>
      wallet.refund({ userId: student.id, amountMinor: '1000', sourceId: key(), businessKey: key(), originalSourceId: spend.sourceId }))));
    // Exactly one terminal winner per hold; exactly one refund per spend (the cap blocks the twin).
    expect(ok(holdRace)).toBe(held.length);
    expect(ok(refundRace)).toBe(spentSources.length);
    const captured = await prisma.studentWalletHold.count({ where: { id: { in: held }, status: 'CAPTURED' } });
    expect(await summary(student.id)).toMatchObject({ reservedMinor: '0', availableMinor: String(55_000 - captured * 1000) });
    await assertLedger(student.id);
  }, 120_000);

  it('20 wallets moving money in parallel never deadlock and each stays exact', async () => {
    const students = await Promise.all(Array.from({ length: 20 }, () => user()));
    for (const student of students) await grant(student.id, '10000');
    const started = Date.now();
    await settle(students.flatMap(student => Array.from({ length: 5 }, () =>
      wallet.spend({ userId: student.id, amountMinor: '1500', sourceId: key(), businessKey: key() }))));
    expect(Date.now() - started).toBeLessThan(60_000);
    for (const student of students) {
      expect(await summary(student.id)).toMatchObject({ availableMinor: '2500' });
      await assertLedger(student.id);
    }
  }, 180_000);

  it('one requester daily cap holds across ten students approved by ten approvers at once', async () => {
    const [requester, ...rest] = await Promise.all(Array.from({ length: 21 }, (_, i) => i === 0 || i > 10 ? staff() : user()));
    const students = rest.slice(0, 10);
    const approvers = rest.slice(10);
    const requests = await Promise.all(students.map(student => wallet.requestAdjustment(requester!.id, key(), {
      userId: student.id, amountMinor: '10000', direction: 'CREDIT', category: 'COMPENSATION', kind: 'COMPENSATION', reason: 'Stress cap check', reference: key(),
    })));
    const results = await settle(requests.map((request, index) => wallet.approveAdjustment(approvers[index]!.id, request.id)));
    expect(ok(results)).toBe(5);
    const approved = await prisma.studentWalletAdjustment.aggregate({ where: { requestedById: requester!.id, status: 'APPROVED' }, _sum: { amountMinor: true } });
    expect(approved._sum.amountMinor).toBe(50_000n);
  }, 60_000);

  it('ten approvers racing on one request credit it exactly once', async () => {
    const [student, requester, ...approvers] = await Promise.all(Array.from({ length: 12 }, (_, i) => i === 0 ? user() : staff()));
    const request = await wallet.requestAdjustment(requester!.id, key(), {
      userId: student!.id, amountMinor: '2500', direction: 'CREDIT', category: 'PROMOTIONAL', kind: 'GIFT', reason: 'Stress approval race', reference: key(),
    });
    await settle(approvers.map(approver => wallet.approveAdjustment(approver.id, request.id)));
    expect(await summary(student!.id)).toMatchObject({ availableMinor: '2500' });
    expect(await prisma.studentWalletJournal.count({ where: { businessKey: `adjustment:${request.id}` } })).toBe(1);
    expect(await prisma.studentWalletAudit.count({ where: { action: 'ADJUSTMENT_APPROVED', data: { path: ['adjustmentId'], equals: request.id } } })).toBe(1);
  }, 60_000);

  it('a kill switch approved mid-storm never deadlocks and stops every spend that starts after it', async () => {
    const [student, requester, approver] = await Promise.all([user(), staff(), staff()]);
    await grant(student!.id, '50000');
    const policies = app.get(StudentWalletPolicyService);
    const policy = await policies.request(requester!.id, { values: { 'studentWallet.spendEnabled': false }, reason: 'Stress kill switch' });
    const storm = Array.from({ length: 20 }, () => wallet.spend({ userId: student!.id, amountMinor: '500', sourceId: key(), businessKey: key() }));
    const [approval] = await settle<unknown>([policies.approve(approver!.id, policy.id), ...storm]);
    expect(approval!.status).toBe('fulfilled');
    await expect(wallet.spend({ userId: student!.id, amountMinor: '500', sourceId: key(), businessKey: key() })).rejects.toThrow('DISABLED');
    await assertLedger(student!.id);
  }, 60_000);

  it('parallel wallet checkouts for three different courses fund exactly one, with cross-resource locks held in order', async () => {
    await setting('studentWallet.mixedSpendEnabled', false);
    const student = await user();
    await grant(student.id, '40000');
    const courses = await Promise.all(Array.from({ length: 3 }, () => prisma.course.create({ data: {
      title: 'Stress camp', slug: `stress-${randomUUID()}`, price: 400, isFree: false, status: 'PUBLISHED', deliveryMode: 'RECORDED',
    } })));
    // Interleave an approval for the same student: student lock → requester lock, against course lock → student lock.
    const [requester, approver] = await Promise.all([staff(), staff()]);
    const extra = await wallet.requestAdjustment(requester.id, key(), {
      userId: student.id, amountMinor: '100', direction: 'CREDIT', category: 'PROMOTIONAL', kind: 'GIFT', reason: 'Stress interleave', reference: key(),
    });
    const results = await settle<unknown>([
      ...courses.map(course => payments.createCoursePayment(student.id, { courseId: course.id, useWallet: true, expectedTotalMinor: '40000' } as never, null, `stress-${randomUUID()}`)),
      wallet.approveAdjustment(approver.id, extra.id),
    ]);
    expect(ok(results.slice(0, 3))).toBe(1);
    expect(results[3]!.status).toBe('fulfilled');
    expect(await prisma.studentWalletJournal.count({ where: { wallet: { userId: student.id }, type: 'PURCHASE' } })).toBe(1);
    expect(await summary(student.id)).toMatchObject({ availableMinor: '100' });
    await assertLedger(student.id);
  }, 120_000);

  // ───────────────────── 1.46.2: one student must not starve the others ─────────────────────

  it('a 60-operation storm on one wallet holds one connection and leaves another student fast', async () => {
    const [noisy, quiet] = await Promise.all([user(), user()]);
    await grant(noisy.id, '50000');
    await grant(quiet.id, '10000');
    let sampling = true; let peak = 0;
    const sampler = (async () => {
      while (sampling) {
        const [row] = await prisma.$queryRaw<{ active: bigint }[]>`
          SELECT count(*)::bigint AS active FROM pg_stat_activity
          WHERE datname = current_database() AND pid <> pg_backend_pid() AND state <> 'idle'`;
        peak = Math.max(peak, Number(row?.active ?? 0));
        await new Promise(resolve => setTimeout(resolve, 5));
      }
    })();
    const storm = Array.from({ length: 60 }, () => wallet.spend({ userId: noisy.id, amountMinor: '100', sourceId: key(), businessKey: key() }));
    const latencies: number[] = [];
    for (let index = 0; index < 5; index++) {
      const started = Date.now();
      await wallet.spend({ userId: quiet.id, amountMinor: '100', sourceId: key(), businessKey: key() });
      latencies.push(Date.now() - started);
    }
    const results = await settle(storm);
    sampling = false; await sampler;
    console.info(`quiet student latency ms: ${latencies.join(', ')}; peak non-idle DB sessions: ${peak}`);
    expect(ok(results)).toBe(60);
    expect(Math.max(...latencies)).toBeLessThan(2_000);
    // The noisy wallet's waiters queue in memory, not on pooled connections.
    expect(peak).toBeLessThanOrEqual(6);
    expect(await summary(quiet.id)).toMatchObject({ availableMinor: '9500' });
    await assertLedger(noisy.id);
  }, 120_000);

  it('beyond the per-student queue depth requests are refused with 429, never half-applied', async () => {
    const student = await user();
    await grant(student.id, '50000');
    const results = await settle(Array.from({ length: 100 }, () =>
      wallet.spend({ userId: student.id, amountMinor: '100', sourceId: key(), businessKey: key() })));
    const busy = results.filter(result => result.status === 'rejected' && String((result.reason as Error).message) === 'WALLET_BUSY').length;
    console.info(`100 parallel spends: ${ok(results)} applied, ${busy} refused WALLET_BUSY`);
    expect(busy).toBeGreaterThan(0);
    expect(ok(results) + busy).toBe(100);
    expect(await summary(student.id)).toMatchObject({ availableMinor: String(50_000 - ok(results) * 100) });
    await assertLedger(student.id);
  }, 120_000);
});
