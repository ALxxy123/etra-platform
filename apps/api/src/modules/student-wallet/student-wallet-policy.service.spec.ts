import { describe, expect, it } from 'vitest';
import { StudentWalletPolicyService } from './student-wallet-policy.service';

describe('wallet policy operator state', () => {
  it('reads current settings independently of pending requests and exposes only editable fields', async () => {
    const pending = { id: 'pending', status: 'PENDING', values: { 'studentWallet.creditsEnabled': true } };
    const prisma = {
      studentWalletPolicyChange: { findMany: async () => [pending] },
      setting: { findMany: async () => [
        { key: 'studentWallet.creditsEnabled', value: false },
        { key: 'studentWallet.cashbackRateBps', value: 250 },
        { key: 'unrelated.secret', value: 'private' },
      ] },
    };
    const service = new StudentWalletPolicyService(prisma as never, {} as never, {} as never);
    const result = await service.list();
    expect(result.items).toEqual([pending]);
    expect(result.currentValues['studentWallet.creditsEnabled']).toBe(false);
    expect(result.currentValues['studentWallet.cashbackRateBps']).toBe(250);
    expect(result.currentValues).not.toHaveProperty('unrelated.secret');
    expect(Object.keys(result.currentValues)).toHaveLength(10);
    expect(result.currentValues['studentWallet.mixedSpendEnabled']).toBe(false);
  });
});
import { vi } from 'vitest';

describe('single manager policy save', () => {
  it.each([true, false])('applies %s and audits the same actor in one transaction', async enabled => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      setting: { upsert: vi.fn().mockResolvedValue({}) },
      studentWalletPolicyChange: { create: vi.fn().mockImplementation(async ({ data }) => ({ id: 'saved', ...data })) },
      studentWalletAudit: { create: vi.fn().mockResolvedValue({}) },
    };
    const transaction = vi.fn(async action => action(tx));
    const invalidate = vi.fn();
    const service = new StudentWalletPolicyService({} as never, { transaction } as never, { invalidate } as never);
    const result = await service.request('manager', { values: { 'studentWallet.creditsEnabled': enabled }, reason: 'Documented policy decision' });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.setting.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: { value: enabled } }));
    expect(result).toMatchObject({ status: 'APPROVED', requestedById: 'manager', approvedById: 'manager' });
    expect(tx.studentWalletAudit.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ actorId: 'manager', action: 'POLICY_APPROVED' }) }));
    expect(invalidate).toHaveBeenCalledOnce();
  });
  it('retains validation and provider activation gates before any transaction', async () => {
    const transaction = vi.fn();
    const service = new StudentWalletPolicyService({} as never, { transaction } as never, {} as never);
    await expect(service.request('manager', { values: { 'studentWallet.creditsEnabled': 'true' }, reason: 'Invalid setting value' })).rejects.toThrow('INVALID_WALLET_POLICY');
    await expect(service.request('manager', { values: { 'studentWallet.refundToWalletEnabled': true }, reason: 'Blocked provider activation' })).rejects.toThrow('PROVIDER_AND_COMPLIANCE_RELEASE_REVIEW_REQUIRED');
    expect(transaction).not.toHaveBeenCalled();
  });
  it('enables mixed payment only with a recorded decision reference', () => {
    const service = new StudentWalletPolicyService({} as never, {} as never, {} as never);
    const values = { 'studentWallet.mixedSpendEnabled': true, 'studentWallet.providerFinalityVerified': true };
    expect(() => service.preview({ values, reason: 'Owner enables mixed payment' })).toThrow('PROVIDER_FINALITY_EVIDENCE_REQUIRED');
    expect(() => service.preview({ values: { 'studentWallet.mixedSpendEnabled': true }, reason: 'Owner enables mixed payment', evidenceReference: '  ' })).toThrow('PROVIDER_FINALITY_EVIDENCE_REQUIRED');
    expect(service.preview({ values, reason: 'Owner enables mixed payment', evidenceReference: 'owner decision 2026-11-11' }))
      .toMatchObject({ values, evidenceReference: 'owner decision 2026-11-11' });
    // Turning it off never needs evidence.
    expect(service.preview({ values: { 'studentWallet.mixedSpendEnabled': false }, reason: 'Pause mixed payment' }).values).toEqual({ 'studentWallet.mixedSpendEnabled': false });
  });
});

describe('cashback rules readiness', () => {
  const rules = (rows: { key: string; value: unknown }[]) => new StudentWalletPolicyService({
    setting: { findMany: async () => rows }, course: { findMany: async () => [] },
  } as never, {} as never, {} as never).cashbackRules();

  it('reports cashback as stopped unless both the cashback and credit switches are on', async () => {
    expect((await rules([])).enabled).toBe(false);
    expect((await rules([{ key: 'studentWallet.cashbackEnabled', value: true }])).enabled).toBe(false);
    const live = await rules([{ key: 'studentWallet.cashbackEnabled', value: true }, { key: 'studentWallet.creditsEnabled', value: true },
      { key: 'studentWallet.cashbackRateBps', value: 500 }]);
    expect(live).toMatchObject({ enabled: true, rateBps: 500, capMinor: '0' });
  });
});
