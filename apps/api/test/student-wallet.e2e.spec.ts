import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { StudentWalletService } from '../src/modules/student-wallet/student-wallet.service';
import { StudentWalletPolicyService } from '../src/modules/student-wallet/student-wallet-policy.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import {
  applyTestEnv, captureOtpCodes, createTestApp, hasTestDatabase,
  registerAndVerify, resetTestSchema, unwrap,
} from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;

/** Real Nest guards + PostgreSQL ledger. Only outbound email is replaced. */
describeE2E('student wallet financial invariants and authorization (database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let wallet: StudentWalletService;
  let http: () => request.Agent;
  let ownerId: string;
  let ownerToken: string;
  let otherToken: string;

  // Wallet requesters and approvers are staff; only ADMIN holds wallet permissions.
  const staff = async () => prisma.user.update({ where: { id: (await user()).id }, data: { role: 'ADMIN' } });
  const user = () => prisma.user.create({ data: {
    email: `${randomUUID()}@wallet.test`, fullName: 'Wallet integration student', status: 'ACTIVE',
  } });
  const flag = (name: string, value: boolean | string[]) => prisma.setting.upsert({
    where: { key: `studentWallet.${name}` },
    create: { key: `studentWallet.${name}`, value, group: 'studentWallet' },
    update: { value },
  });
  const command = (userId: string, amountMinor: string, sourceId = randomUUID()) => ({
    userId, amountMinor, sourceId, businessKey: randomUUID(), reason: 'Integration financial invariant',
  });
  const cashback = (userId: string, amountMinor: string, key = randomUUID()) => wallet.awardCashback({
    userId, sourceId: key, businessKey: key, eligibleExternalMinor: amountMinor,
    rateBps: 10_000, availableAt: new Date(0), reason: 'Verified external test payment',
  });
  const grant = async (userId: string, amountMinor: string, category: 'PROMOTIONAL' | 'COMPENSATION' = 'PROMOTIONAL') => {
    const [requester, approver] = await Promise.all([staff(), staff()]);
    const adjustment = await wallet.requestAdjustment(requester.id, randomUUID(), {
      userId, amountMinor, direction: 'CREDIT', category, kind: category === 'COMPENSATION' ? 'COMPENSATION' : 'GIFT',
      reason: 'Independent reviewed test award', reference: randomUUID(),
    });
    return wallet.approveAdjustment(approver.id, adjustment.id);
  };
  const summary = (userId: string) => wallet.getSummary(userId, true);

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    wallet = app.get(StudentWalletService);
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);
    const email = `${randomUUID()}@wallet.test`;
    ownerToken = await registerAndVerify(http, codes, {
      email, fullName: 'Wallet owner', password: 'WalletPass123',
    });
    ownerId = (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
    otherToken = await registerAndVerify(http, codes, {
      email: `${randomUUID()}@wallet.test`, fullName: 'Another student', password: 'WalletPass123',
    });
  }, 180_000);

  beforeEach(async () => {
    for (const name of ['visible', 'creditsEnabled', 'spendEnabled', 'cashbackEnabled', 'mixedSpendEnabled', 'providerFinalityVerified'])
      await flag(name, true);
    await flag('allowlist', []);
  });

  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); });

  it('stores exact halalas and keeps every journal, projection and lot balanced', async () => {
    const student = await user();
    await grant(student.id, '10000');
    await wallet.spend(command(student.id, '8500'));
    expect(await summary(student.id)).toMatchObject({ availableMinor: '1500', reservedMinor: '0', pendingMinor: '0' });
    const accountRows = await prisma.studentWalletAccount.findMany({ where: { wallet: { userId: student.id } }, include: { postings: true } });
    for (const account of accountRows)
      expect(account.postings.reduce((sum, posting) => sum + posting.creditMinor - posting.debitMinor, 0n)).toBe(account.balanceMinor);
    const journals = await prisma.studentWalletJournal.findMany({ where: { wallet: { userId: student.id } }, include: { postings: true } });
    expect(journals).toHaveLength(2);
    for (const journal of journals)
      expect(journal.postings.reduce((sum, posting) => sum + posting.creditMinor - posting.debitMinor, 0n)).toBe(0n);
    expect(await wallet.reconcile(student.id)).toMatchObject({ passed: true, differences: [] });
  });

  it('serializes 20 concurrent purchases so successful debits never exceed the budget', async () => {
    const student = await user();
    await grant(student.id, '10000');
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => wallet.spend(command(student.id, '1000'))));
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(10);
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(10);
    expect(await summary(student.id)).toMatchObject({ availableMinor: '0', totalSpentMinor: '10000' });
    expect(await prisma.studentWalletJournal.count({ where: { wallet: { userId: student.id }, type: 'PURCHASE' } })).toBe(10);
    expect((await wallet.reconcile(student.id)).passed).toBe(true);
  }, 60_000);

  it('replays concurrent retries exactly once and rejects a changed payload for the same key', async () => {
    const student = await user();
    await grant(student.id, '10000');
    const purchase = command(student.id, '1500');
    const results = await Promise.all(Array.from({ length: 5 }, () => wallet.spend(purchase)));
    expect(new Set(results.map(result => result.journalId)).size).toBe(1);
    expect(await summary(student.id)).toMatchObject({ availableMinor: '8500' });
    await expect(wallet.spend({ ...purchase, amountMinor: '1501' })).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    expect(await summary(student.id)).toMatchObject({ availableMinor: '8500' });
  });

  it('rolls back an insufficient debit without creating a journal or consuming lots', async () => {
    const student = await user();
    await grant(student.id, '1000');
    const purchase = command(student.id, '1001');
    await expect(wallet.spend(purchase)).rejects.toThrow('INSUFFICIENT_AVAILABLE_BALANCE');
    expect(await prisma.studentWalletJournal.count({ where: { businessKey: purchase.businessKey } })).toBe(0);
    expect(await summary(student.id)).toMatchObject({ availableMinor: '1000' });
    expect((await wallet.reconcile(student.id)).passed).toBe(true);
  });

  it('holds pending cashback outside spendable funds and floors the award once', async () => {
    const student = await user();
    const input = { userId: student.id, sourceId: randomUUID(), businessKey: randomUUID(), eligibleExternalMinor: '999', rateBps: 333, availableAt: new Date(Date.now() + 86_400_000) };
    await wallet.awardCashback(input);
    expect(await summary(student.id)).toMatchObject({ availableMinor: '0', pendingMinor: '33' });
    await expect(wallet.spend(command(student.id, '1'))).rejects.toThrow('INSUFFICIENT_AVAILABLE_BALANCE');
    expect((await wallet.reconcile(student.id)).passed).toBe(true);
  });

  it('blocks fresh credits and spend after kill switches but permits reads and prior hold settlement', async () => {
    const student = await user();
    await grant(student.id, '10000');
    const hold = await wallet.reserve(command(student.id, '3000'));
    await flag('creditsEnabled', false);
    await flag('spendEnabled', false);
    // Settlement must finish: an award that cannot be paid is forfeited (audited), never an endless retry.
    expect(await cashback(student.id, '1')).toBeNull();
    await expect(wallet.spend(command(student.id, '1'))).rejects.toThrow('DISABLED');
    expect(await summary(student.id)).toMatchObject({ availableMinor: '7000', reservedMinor: '3000' });
    await wallet.capture({ userId: student.id, holdId: hold.holdId!, sourceId: randomUUID(), businessKey: randomUUID() });
    expect(await summary(student.id)).toMatchObject({ availableMinor: '7000', reservedMinor: '0' });
  });

  it('requires verified provider finality before any mixed hold or release', async () => {
    const student = await user();
    await grant(student.id, '1000');
    await flag('providerFinalityVerified', false);
    await expect(wallet.reserve(command(student.id, '100'))).rejects.toThrow('DISABLED');
    await flag('providerFinalityVerified', true);
    const held = await wallet.reserve(command(student.id, '100'));
    await expect(wallet.release({ userId: student.id, holdId: held.holdId!, sourceId: randomUUID(), businessKey: randomUUID(), finalityConfirmed: false } as never)).rejects.toThrow('PAYMENT_UNDER_REVIEW');
    expect(await summary(student.id)).toMatchObject({ reservedMinor: '100' });
  });

  it('keeps a frozen wallet readable and releases prior obligations while rejecting new money movement', async () => {
    const student = await user();
    await grant(student.id, '1000');
    const held = await wallet.reserve(command(student.id, '200'));
    await prisma.studentWallet.update({ where: { userId: student.id }, data: { status: 'FROZEN' } });
    await expect(wallet.spend(command(student.id, '1'))).rejects.toThrow('WALLET_FROZEN');
    expect(await cashback(student.id, '1')).toBeNull();
    expect(await wallet.getSummary(student.id)).toMatchObject({ status: 'FROZEN', availableMinor: '800', reservedMinor: '200' });
    await wallet.release({ userId: student.id, holdId: held.holdId!, sourceId: randomUUID(), businessKey: randomUUID(), finalityConfirmed: true });
    expect(await wallet.getSummary(student.id)).toMatchObject({ status: 'FROZEN', availableMinor: '1000', reservedMinor: '0' });
    expect((await wallet.reconcile(student.id)).passed).toBe(true);
  });

  it('allows exactly one terminal winner when capture and release race', async () => {
    const student = await user();
    await grant(student.id, '1000');
    const held = await wallet.reserve(command(student.id, '600'));
    const base = { userId: student.id, holdId: held.holdId!, sourceId: randomUUID() };
    const results = await Promise.allSettled([
      wallet.capture({ ...base, businessKey: randomUUID() }),
      wallet.release({ ...base, businessKey: randomUUID(), finalityConfirmed: true }),
    ]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1);
    const hold = await prisma.studentWalletHold.findUniqueOrThrow({ where: { id: held.holdId } });
    expect(['CAPTURED', 'RELEASED']).toContain(hold.status);
    expect(await summary(student.id)).toMatchObject({ availableMinor: hold.status === 'CAPTURED' ? '400' : '1000', reservedMinor: '0' });
    expect((await wallet.reconcile(student.id)).passed).toBe(true);
  });

  it('restores original reward categories on partial refunds and enforces the cumulative funding cap', async () => {
    const student = await user();
    await grant(student.id, '4000', 'PROMOTIONAL');
    await grant(student.id, '6000', 'COMPENSATION');
    const purchase = command(student.id, '8500');
    await wallet.spend(purchase);
    const first = { ...command(student.id, '3000'), originalSourceId: purchase.sourceId };
    const refunded = await wallet.refund(first);
    expect(await wallet.refund(first)).toEqual(refunded);
    await wallet.refund({ ...command(student.id, '5500'), originalSourceId: purchase.sourceId });
    await expect(wallet.refund({ ...command(student.id, '1'), originalSourceId: purchase.sourceId })).rejects.toThrow('REFUND_EXCEEDS_WALLET_FUNDING');
    expect(await summary(student.id)).toMatchObject({ availableMinor: '10000' });
    const lots = await prisma.studentWalletLot.findMany({ where: { wallet: { userId: student.id } } });
    expect(lots.map(lot => [lot.category, lot.availableMinor.toString(), lot.consumedMinor.toString()]).sort()).toEqual([
      ['COMPENSATION', '6000', '0'], ['PROMOTIONAL', '4000', '0'],
    ]);
    expect((await wallet.reconcile(student.id)).passed).toBe(true);
  });

  it('enforces independent adjustment approval and atomically applies a simultaneous daily limit', async () => {
    const [student, requester, approver] = await Promise.all([user(), staff(), staff()]);
    const make = (amountMinor: string) => wallet.requestAdjustment(requester.id, randomUUID(), {
      userId: student.id, amountMinor, direction: 'CREDIT', category: 'COMPENSATION', kind: 'COMPENSATION', reason: 'Reviewed compensation', reference: randomUUID(),
    });
    const requests = await Promise.all([make('30000'), make('30000')]);
    await expect(wallet.approveAdjustment(requester.id, requests[0].id)).rejects.toThrow('INDEPENDENT_APPROVAL_REQUIRED');
    const results = await Promise.allSettled(requests.map(item => wallet.approveAdjustment(approver.id, item.id)));
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1);
    expect(await summary(student.id)).toMatchObject({ availableMinor: '30000' });
  });

  it('applies one requester daily limit across different students approved in parallel', async () => {
    const [first, second, requester, approver] = await Promise.all([user(), user(), staff(), staff()]);
    const make = (userId: string) => wallet.requestAdjustment(requester.id, randomUUID(), {
      userId, amountMinor: '30000', direction: 'CREDIT', category: 'COMPENSATION', kind: 'COMPENSATION', reason: 'Reviewed compensation', reference: randomUUID(),
    });
    const requests = await Promise.all([make(first.id), make(second.id)]);
    const results = await Promise.allSettled(requests.map(item => wallet.approveAdjustment(approver.id, item.id)));
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find(result => result.status === 'rejected') as PromiseRejectedResult;
    expect(String(rejected.reason?.message)).toContain('DAILY_ADJUSTMENT_LIMIT');
    const balances = await Promise.all([summary(first.id), summary(second.id)]);
    expect(balances.map(item => item.availableMinor).sort()).toEqual(['0', '30000']);
  });

  it('records a single approval when the same adjustment is approved twice in parallel', async () => {
    const [student, requester, a, b] = await Promise.all([user(), staff(), staff(), staff()]);
    const request = await wallet.requestAdjustment(requester.id, randomUUID(), {
      userId: student.id, amountMinor: '500', direction: 'CREDIT', category: 'PROMOTIONAL', kind: 'GIFT', reason: 'Reviewed promotional grant', reference: randomUUID(),
    });
    await Promise.allSettled([wallet.approveAdjustment(a.id, request.id), wallet.approveAdjustment(b.id, request.id)]);
    expect(await summary(student.id)).toMatchObject({ availableMinor: '500' });
    expect(await prisma.studentWalletAudit.count({ where: { action: 'ADJUSTMENT_APPROVED', data: { path: ['adjustmentId'], equals: request.id } } })).toBe(1);
  });

  it('prevents self-awards, unsupported external refund credits and debit overdrafts on approval', async () => {
    const [student, requester, approver] = await Promise.all([user(), staff(), staff()]);
    const input = { userId: student.id, amountMinor: '100', direction: 'CREDIT' as const, category: 'PROMOTIONAL' as const, kind: 'GIFT' as const, reason: 'Explicit review reason', reference: randomUUID() };
    await expect(wallet.requestAdjustment(student.id, randomUUID(), input)).rejects.toThrow('SELF_AWARD_FORBIDDEN');
    await expect(wallet.requestAdjustment(requester.id, randomUUID(), { ...input, category: 'REFUND' })).rejects.toThrow('EXTERNAL_REFUND_TO_WALLET_DISABLED');
    await expect(wallet.requestAdjustment(requester.id, randomUUID(), { ...input, kind: 'COMPENSATION' })).rejects.toThrow('INVALID_ADJUSTMENT_KIND');
    await expect(wallet.requestAdjustment(requester.id, randomUUID(), { ...input, direction: 'DEBIT' })).rejects.toThrow('INVALID_ADJUSTMENT_KIND');
    const debit = await wallet.requestAdjustment(requester.id, randomUUID(), { ...input, direction: 'DEBIT', kind: 'SETTLEMENT' });
    await expect(wallet.approveAdjustment(approver.id, debit.id)).rejects.toThrow('INSUFFICIENT_AVAILABLE_BALANCE');
    expect(await summary(student.id)).toMatchObject({ availableMinor: '0' });
    expect((await prisma.studentWalletAdjustment.findUniqueOrThrow({ where: { id: debit.id } })).status).toBe('PENDING');
  });

  it('requires independent policy approval and prevents generic settings from bypassing wallet controls', async () => {
    const [requester, approver, student] = await Promise.all([staff(), staff(), user()]);
    const policies = app.get(StudentWalletPolicyService);
    await expect(app.get(SettingsService).update({ 'studentWallet.creditsEnabled': false })).rejects.toThrow();
    const policy = await policies.request(requester.id, {
      values: { 'studentWallet.creditsEnabled': false }, reason: 'Pause new wallet rewards',
    });
    expect((await wallet.capabilities(student.id)).creditsEnabled).toBe(true);
    await expect(policies.approve(requester.id, policy.id)).rejects.toThrow('INDEPENDENT_APPROVAL_REQUIRED');
    await policies.approve(approver.id, policy.id);
    expect((await wallet.capabilities(student.id)).creditsEnabled).toBe(false);
    expect(await cashback(student.id, '100')).toBeNull();
    expect(() => policies.preview({ values: { 'studentWallet.mixedSpendEnabled': true }, reason: 'Attempt activation before provider review' })).toThrow('PROVIDER_AND_COMPLIANCE_RELEASE_REVIEW_REQUIRED');
    expect(() => policies.preview({ values: { 'studentWallet.refundToWalletEnabled': true }, reason: 'Attempt activation before compliance review' })).toThrow('PROVIDER_AND_COMPLIANCE_RELEASE_REVIEW_REQUIRED');
    expect(await prisma.studentWalletAudit.count({ where: { action: 'POLICY_APPROVED', actorId: approver.id } })).toBe(1);
  });

  it('keeps student transaction details scoped to the authenticated owner and blocks admin writes', async () => {
    const award = await grant(ownerId, '1000');
    const own = await http().get(`/api/student-wallet/me/transactions/${award.journalId}`).set('Authorization', `Bearer ${ownerToken}`).expect(200);
    const publicEntry = unwrap<Record<string, unknown>>(own.body);
    expect(publicEntry).not.toHaveProperty('actorId');
    expect(publicEntry).not.toHaveProperty('fingerprint');
    // The student reads the chosen label, never the reviewer's internal reason (nor can search it).
    expect(publicEntry.reason).toBe('هدية من إدارة إترا');
    const search = await http().get('/api/student-wallet/me/transactions?q=Independent').set('Authorization', `Bearer ${ownerToken}`).expect(200);
    expect(unwrap<{ items: unknown[] }>(search.body).items).toHaveLength(0);
    await http().get(`/api/student-wallet/me/transactions/${award.journalId}`).set('Authorization', `Bearer ${otherToken}`).expect(404);
    await http().get('/api/student-wallet/me').expect(401);
    await http().post('/api/student-wallet/admin/adjustments').set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', randomUUID()).send({ userId: ownerId, amountMinor: '100000', direction: 'CREDIT', category: 'PROMOTIONAL', kind: 'GIFT', reason: 'Attempted student grant', reference: 'test' }).expect(403);
  });

  it('enforces immutable journals/postings and rejects an unbalanced raw SQL transaction at commit', async () => {
    const student = await user();
    await grant(student.id, '1000');
    const journal = await prisma.studentWalletJournal.findFirstOrThrow({ where: { wallet: { userId: student.id } }, include: { postings: true } });
    await expect(prisma.studentWalletJournal.update({ where: { id: journal.id }, data: { amountMinor: 2000n } })).rejects.toThrow();
    await expect(prisma.studentWalletJournal.delete({ where: { id: journal.id } })).rejects.toThrow();
    await expect(prisma.studentWalletPosting.update({ where: { id: journal.postings[0].id }, data: { creditMinor: 2000n } })).rejects.toThrow();
    const key = randomUUID();
    await expect(prisma.$transaction(async tx => {
      const raw = await tx.studentWalletJournal.create({ data: {
        walletId: journal.walletId, businessKey: key, fingerprint: 'raw-unbalanced', type: 'ADJUSTMENT_CREDIT',
        sourceId: key, reason: 'Should roll back at deferred balance constraint', amountMinor: 1n,
        signedAmountMinor: 1n, balanceAfterMinor: 1001n, result: {},
      } });
      await tx.studentWalletPosting.create({ data: { journalId: raw.id, accountId: journal.postings[0].accountId, creditMinor: 1n } });
    })).rejects.toThrow();
    expect(await prisma.studentWalletJournal.count({ where: { businessKey: key } })).toBe(0);
    expect(await summary(student.id)).toMatchObject({ availableMinor: '1000' });
    expect((await wallet.reconcile(student.id)).passed).toBe(true);
  });

  it('prevents direct negative balances, balance minting and deletion of financial history', async () => {
    const student = await user();
    await grant(student.id, '1000');
    const account = await prisma.studentWalletAccount.findFirstOrThrow({ where: { wallet: { userId: student.id }, bucket: 'AVAILABLE' } });
    await expect(prisma.studentWalletAccount.update({ where: { id: account.id }, data: { balanceMinor: -1n } })).rejects.toThrow();
    await expect(prisma.studentWalletAccount.update({ where: { id: account.id }, data: { balanceMinor: 2000n } })).rejects.toThrow();
    await expect(prisma.user.delete({ where: { id: student.id } })).rejects.toThrow();
    expect(await summary(student.id)).toMatchObject({ availableMinor: '1000' });
  });
});
