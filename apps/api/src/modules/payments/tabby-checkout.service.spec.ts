import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { TabbyCheckoutService } from './tabby-checkout.service';

function harness(user: Record<string, unknown> | null, payments: unknown[] = []) {
  const prisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue(user),
      update: vi.fn().mockResolvedValue({}),
    },
    payment: { findMany: vi.fn().mockResolvedValue(payments) },
  };
  return { service: new TabbyCheckoutService(prisma as never), prisma };
}

const baseUser = {
  fullName: 'سارة أحمد',
  email: 'sara@example.com',
  phone: '0501234567',
  createdAt: new Date('2026-02-01T00:00:00Z'),
  emailVerifiedAt: new Date('2026-02-01T00:05:00Z'),
  googleId: 'g-1',
};

describe('TabbyCheckoutService.buyerFor', () => {
  it('يبني المشتري من الحساب ويوحّد الجوال', async () => {
    const { service, prisma } = harness(baseUser);
    const buyer = await service.buyerFor('user-1', 'pay-now');
    expect(buyer).toMatchObject({
      userId: 'user-1',
      name: 'سارة أحمد',
      email: 'sara@example.com',
      phone: '+966501234567',
      registeredSince: baseUser.createdAt,
      emailVerified: true,
      socialConnected: true,
      history: [],
    });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('يستثني الدفعة الحالية ويقرأ الأحدث أولاً', async () => {
    const paidAt = new Date('2026-05-01T00:00:00Z');
    const { service, prisma } = harness(baseUser, [
      { createdAt: new Date('2026-04-30T00:00:00Z'), paidAt, amount: '300.00', status: 'PAID', provider: 'STREAMPAY', description: 'شراء', course: { title: 'معسكر أ' } },
      { createdAt: new Date('2026-04-01T00:00:00Z'), paidAt: null, amount: 50, status: 'FAILED', provider: 'TABBY', description: 'وصف', course: null },
    ]);
    const buyer = await service.buyerFor('user-1', 'pay-now');
    expect(prisma.payment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1', id: { not: 'pay-now' } },
        orderBy: { createdAt: 'desc' },
      }),
    );
    expect(buyer.history).toEqual([
      { purchasedAt: paidAt, amount: 300, status: 'PAID', provider: 'STREAMPAY', title: 'معسكر أ' },
      { purchasedAt: new Date('2026-04-01T00:00:00Z'), amount: 50, status: 'FAILED', provider: 'TABBY', title: 'وصف' },
    ]);
  });

  it('بلا جوال في الحساب: يحفظ المُدخل موحَّداً', async () => {
    const { service, prisma } = harness({ ...baseUser, phone: null });
    const buyer = await service.buyerFor('user-1', null, '05 1234 5678');
    expect(buyer.phone).toBe('+966512345678');
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { phone: '+966512345678' },
    });
  });

  it('لا يكتب فوق جوال محفوظ — المُدخل لهذه العملية وحدها', async () => {
    const { service, prisma } = harness(baseUser);
    const buyer = await service.buyerFor('user-1', null, '0559999999');
    expect(buyer.phone).toBe('+966559999999');
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...baseUser, phone: null }, undefined],
    [{ ...baseUser, phone: '12345' }, undefined],
    [baseUser, '0123'],
  ])('يرفض بلا جوال سعودي صالح', async (user, input) => {
    const { service } = harness(user);
    await expect(service.buyerFor('user-1', null, input)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('مستخدم غير موجود', async () => {
    const { service } = harness(null);
    await expect(service.buyerFor('ghost', null)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('TabbyCheckoutService.buyerFor — بلا حفظ', () => {
  it('الفحص المسبق لا يكتب الجوال في الحساب', async () => {
    const { service, prisma } = harness({ ...baseUser, phone: null });
    const buyer = await service.buyerFor('user-1', null, '0501234567', { persistPhone: false });
    expect(buyer.phone).toBe('+966501234567');
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});

describe('TabbyCheckoutService.contactFor', () => {
  it('لا يكتب شيئاً، والجوال null إن لم يُعرف', async () => {
    const { service, prisma } = harness({ ...baseUser, phone: null });
    const contact = await service.contactFor('user-1');
    expect(contact.phone).toBeNull();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});

describe('رمز خطأ الجوال الثابت', () => {
  it('جوال ناقص أو غير سعودي ⇒ ٤٠٠ برمز TABBY_PHONE_REQUIRED (الواجهة تقرّر بالرمز)', async () => {
    for (const [user, input] of [[{ ...baseUser, phone: null }, undefined], [baseUser, '0123']] as const) {
      const { service } = harness(user);
      const error = await service.buyerFor('user-1', null, input).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toMatchObject({ code: 'TABBY_PHONE_REQUIRED' });
    }
  });
});
