import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { StudentWalletService } from '../src/modules/student-wallet/student-wallet.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema } from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;

/** Regression fixtures only; financial journals and constraints run on real PostgreSQL. */
describeE2E('source-linked cashback recovery after restoration (database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let wallet: StudentWalletService;
  // Wallet requesters and approvers are staff; only ADMIN holds wallet permissions.
  const staff = async () => prisma.user.update({ where: { id: (await user()).id }, data: { role: 'ADMIN' } });
  const user = () => prisma.user.create({ data: {
    email: `${randomUUID()}@wallet-recovery.test`, fullName: 'Recovery audit student', status: 'ACTIVE',
  } });
  const command = (userId: string, amountMinor: string, sourceId = randomUUID()) => ({
    userId, amountMinor, sourceId, businessKey: randomUUID(), reason: 'Recovery regression fixture',
  });
  const award = async (userId: string) => {
    const sourceId = randomUUID();
    await wallet.awardCashback({ userId, sourceId, businessKey: randomUUID(), eligibleExternalMinor: '10000',
      rateBps: 1000, availableAt: new Date(0), reason: 'Verified fixture purchase A' });
    return sourceId;
  };
  const summary = (userId: string) => wallet.getSummary(userId, true);
  const recovery = async (userId: string, sourceId: string) => {
    const account = await prisma.studentWallet.findUniqueOrThrow({ where: { userId } });
    return prisma.studentWalletCashbackAward.findUniqueOrThrow({ where: { walletId_sourceId: { walletId: account.id, sourceId } } });
  };

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    wallet = app.get(StudentWalletService);
  }, 180_000);
  beforeEach(async () => {
    for (const name of ['visible', 'creditsEnabled', 'spendEnabled', 'cashbackEnabled', 'mixedSpendEnabled', 'providerFinalityVerified']) {
      const key = `studentWallet.${name}`;
      await prisma.setting.upsert({ where: { key }, create: { key, value: true }, update: { value: true } });
    }
    await prisma.setting.upsert({ where: { key: 'studentWallet.allowlist' },
      create: { key: 'studentWallet.allowlist', value: [] }, update: { value: [] } });
  });
  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); });

  it('withdraws partially revoked cashback when its later wallet purchase is refunded', async () => {
    const buyer = await user();
    const sourceId = await award(buyer.id);
    const purchase = command(buyer.id, '1000');
    await wallet.spend(purchase);
    await wallet.adjustCashbackForRefund({ userId: buyer.id, sourceId, businessKey: randomUUID(), cumulativeRefundedMinor: '5000' });
    expect(await summary(buyer.id)).toMatchObject({ availableMinor: '0', rewardRecoveryMinor: '500' });
    const refund = { ...command(buyer.id, '1000'), businessKey: 'r'.repeat(180), originalSourceId: purchase.sourceId };
    await wallet.refund(refund);
    await wallet.refund(refund);
    expect(await summary(buyer.id)).toMatchObject({ availableMinor: '500', rewardRecoveryMinor: '0' });
    expect(await recovery(buyer.id, sourceId)).toMatchObject({ reversedMinor: 500n, recoveryMinor: 0n, status: 'AVAILABLE' });
    expect(await prisma.studentWalletJournal.count({ where: { wallet: { userId: buyer.id }, type: 'RECOVERY_SETTLEMENT' } })).toBe(1);
    expect((await wallet.reconcile(buyer.id)).passed).toBe(true);
  });

  it.each([
    { refund: '5000', available: '500', reversal: 500n },
    { refund: 'ALL', available: '0', reversal: 1000n },
  ] as const)('settles revoked reserved cashback on release for $refund original refund', async ({ refund, available, reversal }) => {
    const buyer = await user();
    const sourceId = await award(buyer.id);
    const hold = await wallet.reserve(command(buyer.id, '1000'));
    if (refund === 'ALL') await wallet.reverseCashback({ userId: buyer.id, sourceId, businessKey: randomUUID() });
    else await wallet.adjustCashbackForRefund({ userId: buyer.id, sourceId, businessKey: randomUUID(), cumulativeRefundedMinor: refund });
    const release = { userId: buyer.id, sourceId: randomUUID(), businessKey: randomUUID(), holdId: hold.holdId!, finalityConfirmed: true as const };
    await wallet.release(release);
    await wallet.release(release);
    expect(await summary(buyer.id)).toMatchObject({ availableMinor: available, reservedMinor: '0', rewardRecoveryMinor: '0' });
    expect(await recovery(buyer.id, sourceId)).toMatchObject({ reversedMinor: reversal, recoveryMinor: 0n });
    expect((await wallet.reconcile(buyer.id)).passed).toBe(true);
  });

  it('leaves unrelated compensation and a later reward untouched when the source is restored', async () => {
    const buyer = await user();
    const sourceId = await award(buyer.id);
    const purchase = command(buyer.id, '1000');
    await wallet.spend(purchase);
    await wallet.reverseCashback({ userId: buyer.id, sourceId, businessKey: randomUUID() });
    const [requester, approver] = await Promise.all([staff(), staff()]);
    const request = await wallet.requestAdjustment(requester.id, randomUUID(), { userId: buyer.id, amountMinor: '2000',
      direction: 'CREDIT', category: 'COMPENSATION', kind: 'COMPENSATION', reason: 'Independent compensation fixture', reference: randomUUID() });
    await wallet.approveAdjustment(approver.id, request.id);
    const unrelated = await award(buyer.id);
    expect(await summary(buyer.id)).toMatchObject({ availableMinor: '3000', rewardRecoveryMinor: '1000' });
    await wallet.refund({ ...command(buyer.id, '1000'), originalSourceId: purchase.sourceId });
    expect(await summary(buyer.id)).toMatchObject({ availableMinor: '3000', rewardRecoveryMinor: '0' });
    const unrelatedLot = await prisma.studentWalletLot.findFirstOrThrow({ where: { sourceId: unrelated } });
    expect(unrelatedLot.availableMinor).toBe(1000n);
    const compensation = await prisma.studentWalletAccount.findFirstOrThrow({ where: { wallet: { userId: buyer.id }, category: 'COMPENSATION', bucket: 'AVAILABLE' } });
    expect(compensation.balanceMinor).toBe(2000n);
    expect((await wallet.reconcile(buyer.id)).passed).toBe(true);
  });

  it('settles a retained deleted owner refund and hold without allowing fresh money actions', async () => {
    const buyer = await user();
    const sourceId = await award(buyer.id);
    const purchase = command(buyer.id, '500');
    await wallet.spend(purchase);
    const hold = await wallet.reserve(command(buyer.id, '500'));
    await prisma.user.update({ where: { id: buyer.id }, data: { deletedAt: new Date() } });
    await expect(wallet.spend(command(buyer.id, '1'))).rejects.toThrow();
    // A purchase settled after deletion forfeits its reward: no fresh money for a deleted owner.
    const lots = await prisma.studentWalletLot.count({ where: { wallet: { userId: buyer.id } } });
    await award(buyer.id);
    expect(await prisma.studentWalletLot.count({ where: { wallet: { userId: buyer.id } } })).toBe(lots);
    await wallet.refund({ ...command(buyer.id, '500'), originalSourceId: purchase.sourceId });
    await wallet.release({ userId: buyer.id, sourceId: randomUUID(), businessKey: randomUUID(), holdId: hold.holdId!, finalityConfirmed: true });
    await wallet.reverseCashback({ userId: buyer.id, sourceId, businessKey: randomUUID() });
    expect(await summary(buyer.id)).toMatchObject({ availableMinor: '0', reservedMinor: '0', rewardRecoveryMinor: '0' });
    expect((await wallet.reconcile(buyer.id)).passed).toBe(true);
  });

  it('captures a retained deleted owner hold while fresh reserve and grant remain blocked', async () => {
    const buyer = await user();
    await award(buyer.id);
    const hold = await wallet.reserve(command(buyer.id, '1000'));
    await prisma.user.update({ where: { id: buyer.id }, data: { deletedAt: new Date() } });
    await expect(wallet.reserve(command(buyer.id, '1'))).rejects.toThrow();
    await wallet.capture({ userId: buyer.id, sourceId: randomUUID(), businessKey: randomUUID(), holdId: hold.holdId! });
    expect(await summary(buyer.id)).toMatchObject({ availableMinor: '0', reservedMinor: '0', totalSpentMinor: '1000' });
    expect((await wallet.reconcile(buyer.id)).passed).toBe(true);
  });

  it('finds only the owner transaction by the exact reference displayed to the student', async () => {
    const [buyer, other] = await Promise.all([user(), user()]);
    await award(buyer.id);
    const rows = await wallet.history(buyer.id);
    const reference = rows.items[0]!.publicId;
    expect((await wallet.history(buyer.id, { q: reference })).items).toHaveLength(1);
    expect((await wallet.history(other.id, { q: reference })).items).toHaveLength(0);
    expect((await wallet.history(buyer.id, { q: 'malformed UUID' })).items).toHaveLength(0);
  });
});
