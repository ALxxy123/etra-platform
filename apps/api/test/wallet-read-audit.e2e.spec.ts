import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { StudentWalletService } from '../src/modules/student-wallet/student-wallet.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema } from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('wallet lifecycle read contracts and bounded admin summaries (database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let wallet: StudentWalletService;
  const user = (name = 'Wallet read audit student') => prisma.user.create({ data: {
    email: `${randomUUID()}@wallet-read.test`, fullName: name, status: 'ACTIVE',
  } });
  const setting = (key: string, value: never) => prisma.setting.upsert({ where: { key },
    create: { key, value }, update: { value } });
  const award = (userId: string, sourceId: string, availableAt: Date) => wallet.awardCashback({
    userId, sourceId, businessKey: randomUUID(), eligibleExternalMinor: '10000', rateBps: 1000,
    availableAt, reason: 'Verified read fixture purchase',
  });

  beforeAll(async () => {
    applyTestEnv(); resetTestSchema();
    ({ app, prisma } = await createTestApp());
    wallet = app.get(StudentWalletService);
  }, 180_000);
  beforeEach(async () => {
    for (const name of ['visible', 'creditsEnabled', 'spendEnabled', 'cashbackEnabled', 'mixedSpendEnabled', 'providerFinalityVerified'])
      await setting(`studentWallet.${name}`, true as never);
    await setting('studentWallet.allowlist', [] as never);
  });
  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); });

  it('separates posted accounting from pending, partially reversed and fully reversed reward state', async () => {
    const [buyer, other] = await Promise.all([user(), user()]);
    const sourceId = randomUUID();
    const availableAt = new Date(Date.now() + 10 * 86_400_000);
    const posted = await award(buyer.id, sourceId, availableAt);
    // Same source string in another wallet must not change this owner's lifecycle.
    await award(other.id, sourceId, new Date(0));
    const originalId = posted!.journalId;
    const pending = (await wallet.history(buyer.id)).items.find(row => row.id === originalId)!;
    expect(pending).toMatchObject({ status: 'POSTED', postingStatus: 'POSTED',
      rewardStatus: 'PENDING', rewardAvailability: 'PENDING', availableAt: availableAt.toISOString() });
    await wallet.adjustCashbackForRefund({ userId: buyer.id, sourceId, businessKey: randomUUID(), cumulativeRefundedMinor: '5000' });
    expect(await wallet.detail(buyer.id, originalId)).toMatchObject({ status: 'POSTED', rewardStatus: 'PARTIALLY_REVERSED', rewardAvailability: 'PENDING' });
    await wallet.reverseCashback({ userId: buyer.id, sourceId, businessKey: randomUUID() });
    expect(await wallet.detail(buyer.id, originalId)).toMatchObject({ status: 'POSTED', rewardStatus: 'REVERSED', rewardAvailability: 'REVERSED' });
    await expect(wallet.detail(other.id, originalId)).rejects.toThrow('TRANSACTION_NOT_FOUND');
  });

  it('returns current owned hold state without changing the immutable posting state', async () => {
    const buyer = await user();
    await award(buyer.id, randomUUID(), new Date(0));
    const command = { userId: buyer.id, sourceId: randomUUID(), businessKey: randomUUID(), amountMinor: '1000' };
    const held = await wallet.reserve(command);
    expect(await wallet.detail(buyer.id, held.journalId)).toMatchObject({ status: 'POSTED', holdStatus: 'RESERVED' });
    await wallet.capture({ userId: buyer.id, holdId: held.holdId!, sourceId: command.sourceId, businessKey: randomUUID() });
    expect((await wallet.history(buyer.id)).items.find(row => row.id === held.journalId)).toMatchObject({ status: 'POSTED', holdStatus: 'CAPTURED' });
  });

  it('summarizes a fifty-wallet page with shared batch reads and preserves each rollout capability', async () => {
    const name = `Wallet batch audit ${randomUUID()}`;
    const buyers = await Promise.all(Array.from({ length: 50 }, () => user(name)));
    await prisma.studentWallet.createMany({ data: buyers.map(buyer => ({ userId: buyer.id })) });
    const funded = buyers[0]!;
    await award(funded.id, randomUUID(), new Date(0));
    await wallet.spend({ userId: funded.id, sourceId: randomUUID(), businessKey: randomUUID(), amountMinor: '250' });
    const expected = await wallet.getSummary(funded.id, true);
    await setting('studentWallet.allowlist', [funded.id] as never);
    const singleSummary = vi.spyOn(wallet, 'getSummary');
    const settingsRead = vi.spyOn(prisma.setting, 'findMany');
    try {
      const page = await wallet.listWallets({ q: name, limit: 50 });
      expect(page.items).toHaveLength(50);
      expect(page.nextCursor).toBeNull();
      expect(singleSummary).not.toHaveBeenCalled();
      expect(settingsRead).toHaveBeenCalledTimes(1);
      const result = page.items.find(row => row.userId === funded.id)!;
      expect(result).toMatchObject({ availableMinor: expected.availableMinor, totalEarnedMinor: expected.totalEarnedMinor,
        totalSpentMinor: expected.totalSpentMinor, rewardRecoveryMinor: '0', user: { name }, featureCapabilities: { visible: true, spendEnabled: true } });
      const empty = page.items.find(row => row.userId !== funded.id)!;
      expect(empty).toMatchObject({ availableMinor: '0', totalEarnedMinor: '0', totalSpentMinor: '0', featureCapabilities: { visible: false, spendEnabled: false } });
      const first = await wallet.listWallets({ q: name, limit: 20 });
      const next = await wallet.listWallets({ q: name, limit: 20, cursor: first.nextCursor! });
      expect(new Set([...first.items, ...next.items].map(row => row.userId)).size).toBe(40);
    } finally { singleSummary.mockRestore(); settingsRead.mockRestore(); }
  });
});
