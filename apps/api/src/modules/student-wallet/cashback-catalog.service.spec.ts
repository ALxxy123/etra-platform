import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { CashbackCatalogService } from './cashback-catalog.service';
import { StudentWalletService } from './student-wallet.service';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const AT = new Date('2026-11-05T12:00:00Z');

function setup(options: {
  flags?: { cashbackEnabled: boolean; creditsEnabled: boolean };
  settings?: Record<string, unknown>;
  courses?: { id: string; price: string }[];
}) {
  const flags = options.flags ?? { cashbackEnabled: true, creditsEnabled: true };
  const settings = { 'studentWallet.cashbackRateBps': 500, 'studentWallet.cashbackCapMinor': '5000', 'studentWallet.cashbackDelayDays': 14, ...options.settings };
  const prisma = {
    setting: { findMany: vi.fn().mockResolvedValue(Object.entries(settings).map(([key, value]) => ({ key, value }))) },
    course: { findMany: vi.fn().mockResolvedValue((options.courses ?? [{ id: A, price: '330' }]).map((row) => ({ id: row.id, price: new Prisma.Decimal(row.price) }))) },
  };
  const wallet = { capabilities: vi.fn().mockResolvedValue(flags), anonymousCapabilities: vi.fn().mockResolvedValue(flags) };
  return { service: new CashbackCatalogService(prisma as never, wallet as never), prisma, wallet };
}

describe('CashbackCatalogService', () => {
  it('offers the general rate on the list price, capped like the purchase', async () => {
    const { service } = setup({ courses: [{ id: A, price: '330' }, { id: B, price: '2000' }] });
    await expect(service.catalog(null, AT)).resolves.toEqual({
      enabled: true,
      delayDays: 14,
      offers: {
        [A]: { rateBps: 500, maxAwardMinor: '1650', capMinor: '5000' },
        // ٥٪ من ٢٠٠٠ = ١٠٠ ريال، والسقف ٥٠ ريالاً.
        [B]: { rateBps: 500, maxAwardMinor: '5000', capMinor: '5000' },
      },
    });
  });

  it('shows nothing unless both switches are on', async () => {
    for (const flags of [{ cashbackEnabled: false, creditsEnabled: true }, { cashbackEnabled: true, creditsEnabled: false }]) {
      const { service, prisma } = setup({ flags });
      await expect(service.catalog(null, AT)).resolves.toEqual({ enabled: false, delayDays: null, offers: {} });
      expect(prisma.course.findMany).not.toHaveBeenCalled();
    }
  });

  it('uses the visitor rollout for anonymous callers and the account rollout when signed in', async () => {
    const visitor = setup({});
    await visitor.service.catalog(null, AT);
    expect(visitor.wallet.anonymousCapabilities).toHaveBeenCalled();
    expect(visitor.wallet.capabilities).not.toHaveBeenCalled();
    const student = setup({});
    await student.service.catalog('student-1', AT);
    expect(student.wallet.capabilities).toHaveBeenCalledWith('student-1');
  });

  it('applies exclusions and active course overrides, ignoring expired ones', async () => {
    const { service } = setup({
      courses: [{ id: A, price: '330' }, { id: B, price: '400' }, { id: C, price: '500' }],
      settings: {
        'studentWallet.cashbackExcludedCourseIds': [A],
        'studentWallet.cashbackCourseOverrides': [
          { courseId: B, rateBps: 1000, capMinor: '10000' },
          { courseId: C, rateBps: 2000, capMinor: '10000', endsAt: '2026-11-01T00:00:00Z' },
        ],
      },
    });
    const { offers } = await service.catalog(null, AT);
    expect(offers[A]).toBeUndefined();
    expect(offers[B]).toEqual({ rateBps: 1000, maxAwardMinor: '4000', capMinor: '10000' });
    expect(offers[C]).toEqual({ rateBps: 500, maxAwardMinor: '2500', capMinor: '5000' });
  });

  it('omits courses whose award is zero (zero rate or zero cap)', async () => {
    const zeroCap = setup({ settings: { 'studentWallet.cashbackCapMinor': '0' } });
    await expect(zeroCap.service.catalog(null, AT)).resolves.toMatchObject({ enabled: true, offers: {} });
    const zeroRate = setup({ settings: { 'studentWallet.cashbackRateBps': 0 } });
    await expect(zeroRate.service.catalog(null, AT)).resolves.toMatchObject({ offers: {} });
  });

  it('keeps halalas exact on fractional prices', async () => {
    const { service } = setup({ courses: [{ id: A, price: '299.5' }] });
    // ٥٪ من ٢٩٩٫٥٠ = ١٤٫٩٧٥ ريال → ١٤٩٧ هللة (تقريب للأسفل كما في الشراء).
    expect((await service.catalog(null, AT)).offers[A]?.maxAwardMinor).toBe('1497');
  });

  it('only lists published paid bootcamps', async () => {
    const { service, prisma } = setup({});
    await service.catalog(null, AT);
    expect(prisma.course.findMany.mock.calls[0]?.[0].where).toEqual({ deletedAt: null, kind: 'BOOTCAMP', status: 'PUBLISHED', isFree: false, price: { gt: 0 } });
  });
});

describe('StudentWalletService.anonymousCapabilities', () => {
  async function anonymous(allowlist: string[]) {
    const rows = [
      { key: 'studentWallet.cashbackEnabled', value: true },
      { key: 'studentWallet.creditsEnabled', value: true },
      { key: 'studentWallet.allowlist', value: allowlist },
    ];
    const prisma = { setting: { findMany: vi.fn().mockResolvedValue(rows) } };
    return new StudentWalletService(prisma as never).anonymousCapabilities();
  }

  it('follows the switches once the launch is general', async () => {
    await expect(anonymous([])).resolves.toMatchObject({ cashbackEnabled: true, creditsEnabled: true });
  });

  it('gives visitors nothing while an allowlist restricts the rollout', async () => {
    await expect(anonymous([A])).resolves.toMatchObject({ cashbackEnabled: false, creditsEnabled: false });
  });
});
