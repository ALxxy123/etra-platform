import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../database/prisma/prisma.service';
import { assertGuidanceRefundAuthorization } from './guidance-refund-authorization';

function setup() {
  const prisma = {
    guidanceEnrollmentPayment: { findUnique: vi.fn().mockResolvedValue({ purpose: 'PURCHASE', status: 'PAID', enrollmentId: 'enrollment', enrollment: { status: 'PAUSED' } }), count: vi.fn().mockResolvedValue(0) },
    guidanceSubscriptionRequest: { findFirst: vi.fn().mockResolvedValue({ id: 'approved' }) },
    guidanceSession: { count: vi.fn().mockResolvedValue(0) },
  };
  return { prisma, db: prisma as unknown as PrismaService, payment: { id: 'payment', metadata: { product: 'guidance_package' } } };
}

describe('Finance cannot bypass guidance refund approval', () => {
  it('leaves other products untouched', async () => {
    const h = setup();
    expect(await assertGuidanceRefundAuthorization(h.db, { ...h.payment, metadata: {} })).toBeNull();
    expect(h.prisma.guidanceEnrollmentPayment.findUnique).not.toHaveBeenCalled();
  });
  it('requires a linked initial purchase whose services are paused', async () => {
    const h = setup();
    h.prisma.guidanceEnrollmentPayment.findUnique.mockResolvedValueOnce(null as never);
    await expect(assertGuidanceRefundAuthorization(h.db, h.payment)).rejects.toThrow();
    h.prisma.guidanceEnrollmentPayment.findUnique.mockResolvedValueOnce({ purpose: 'RENEWAL', status: 'PAID', enrollmentId: 'enrollment', enrollment: { status: 'PAUSED' } });
    await expect(assertGuidanceRefundAuthorization(h.db, h.payment)).rejects.toThrow();
    h.prisma.guidanceEnrollmentPayment.findUnique.mockResolvedValueOnce({ purpose: 'PURCHASE', status: 'PAID', enrollmentId: 'enrollment', enrollment: { status: 'ACTIVE' } });
    await expect(assertGuidanceRefundAuthorization(h.db, h.payment)).rejects.toThrow();
  });
  it('requires approval matching this payment', async () => {
    const h = setup();
    h.prisma.guidanceSubscriptionRequest.findFirst.mockResolvedValue(null as never);
    await expect(assertGuidanceRefundAuthorization(h.db, h.payment)).rejects.toThrow();
  });
  it('rejects subsequent paid use or paid renewals', async () => {
    const h = setup();
    h.prisma.guidanceSession.count.mockResolvedValueOnce(1);
    await expect(assertGuidanceRefundAuthorization(h.db, h.payment)).rejects.toThrow();
    h.prisma.guidanceEnrollmentPayment.count.mockResolvedValueOnce(1);
    await expect(assertGuidanceRefundAuthorization(h.db, h.payment)).rejects.toThrow();
  });
  it('permits a frozen policy approval without asserting provider success', async () => {
    const h = setup();
    expect(await assertGuidanceRefundAuthorization(h.db, h.payment)).toEqual({ daysSincePayment: null, outsideWindow: false, bootcampStarted: false });
  });
});
