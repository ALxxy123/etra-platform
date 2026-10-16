import { describe, expect, it, vi } from 'vitest';
import { CouponsService } from './coupons.service';

const coupon = {
  id: 'coupon-1',
  code: 'LIMIT',
  type: 'FIXED',
  value: 10,
  maxDiscount: null,
  minAmount: null,
  scope: 'ALL',
  courseIds: [],
  maxRedemptions: 1,
  maxPerUser: 1,
  redemptionCount: 0,
  startsAt: null,
  expiresAt: null,
  isActive: true,
};

describe('coupon reservation boundary', () => {
  it('locks the coupon before quota checks and creates payment within the same transaction', async () => {
    const events: string[] = [];
    const tx = {
      $queryRaw: vi.fn().mockImplementation(async () => {
        events.push('lock');
        return [{ id: coupon.id }];
      }),
      coupon: {
        findUnique: vi.fn().mockImplementation(async () => {
          events.push('read');
          return coupon;
        }),
      },
      couponRedemption: { count: vi.fn().mockResolvedValue(0) },
      payment: { count: vi.fn().mockResolvedValue(0) },
    };
    const prisma = {
      $transaction: vi.fn().mockImplementation(async (run) => {
        const result = await run(tx);
        events.push('commit');
        return result;
      }),
    };
    const service = new CouponsService(prisma as never, {} as never);
    const result = await service.reserveForPurchase(
      ' limit ',
      'buyer-1',
      { kind: 'course', courseId: 'course-1', amount: 100 },
      async (resolved, db) => {
        expect(db).toBe(tx);
        expect(resolved.discount).toBe(10);
        events.push('create-payment');
        return 'payment-1';
      },
    );
    expect(result).toBe('payment-1');
    expect(events).toEqual(['lock', 'read', 'create-payment', 'commit']);
    expect(tx.$queryRaw.mock.calls[0]?.[0].join('?')).toContain('FOR UPDATE');
    expect(tx.$queryRaw.mock.calls[0]?.[1]).toBe('LIMIT');
    const where = tx.payment.count.mock.calls[0]![0].where;
    expect(where.createdAt).toBeUndefined();
    expect(where.OR).toEqual(
      expect.arrayContaining([
        { status: 'PENDING' },
        { status: 'PAID', redemption: { is: null } },
        {
          status: 'FAILED',
          provider: 'STREAMPAY',
          moyasarPaymentId: { not: null },
        },
        {
          status: 'FAILED',
          metadata: { path: ['couponHoldActive'], equals: true },
        },
      ]),
    );
  });

  it('never creates the payment when a pending hold exhausts quota', async () => {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      coupon: { findUnique: vi.fn().mockResolvedValue(coupon) },
      couponRedemption: { count: vi.fn().mockResolvedValue(0) },
      payment: { count: vi.fn().mockResolvedValue(1) },
    };
    const service = new CouponsService(
      { $transaction: (run: (db: unknown) => unknown) => run(tx) } as never,
      {} as never,
    );
    const create = vi.fn();
    await expect(
      service.reserveForPurchase(
        'LIMIT',
        'buyer-1',
        { kind: 'course', courseId: 'course-1', amount: 100 },
        create,
      ),
    ).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });
});
