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
    expect(Object.keys(result.currentValues)).toHaveLength(6);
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
});
