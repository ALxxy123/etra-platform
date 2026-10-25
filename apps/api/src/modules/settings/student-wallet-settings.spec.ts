import { describe, expect, it, vi } from 'vitest';
import { SettingsService } from './settings.service';
import { SETTINGS_CATALOG } from './settings.catalog';

describe('student wallet financial policy boundary', () => {
  it('rejects wallet activation through the generic editor before any DB write', async () => {
    const prisma = { $transaction: vi.fn() };
    const service = new SettingsService(prisma as never, {} as never);
    await expect(service.update({ 'studentWallet.spendEnabled': true })).rejects.toThrow(
      'عدّل إعدادات المحفظة',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a bundled public-setting change with a wallet activation atomically', async () => {
    const prisma = { $transaction: vi.fn() };
    const service = new SettingsService(prisma as never, {} as never);
    await expect(service.update({
      'store.name': 'ETRA', 'studentWallet.visible': true,
    })).rejects.toThrow();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('starts every money-writing and provider verification gate closed and keeps them private', () => {
    for (const key of [
      'studentWallet.visible', 'studentWallet.creditsEnabled',
      'studentWallet.spendEnabled', 'studentWallet.cashbackEnabled',
      'studentWallet.refundToWalletEnabled', 'studentWallet.mixedSpendEnabled',
      'studentWallet.providerFinalityVerified',
    ] as const) {
      expect(SETTINGS_CATALOG[key].default).toBe(false);
      expect(SETTINGS_CATALOG[key].publicRead).toBe(false);
    }
    expect(SETTINGS_CATALOG['studentWallet.allowlist'].default).toEqual([]);
  });
});
