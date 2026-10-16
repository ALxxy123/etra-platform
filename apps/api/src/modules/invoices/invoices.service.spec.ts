import { describe, expect, it, vi } from 'vitest';
import type { Payment } from '@prisma/client';
import { InvoicesService } from './invoices.service';

/**
 * أرقام الفاتورة تحكمها في القاعدة ثابتة واحدة:
 * `invoices_subtotal_minus_discount_matches_total` ⇒ subtotal − discount = total.
 *
 * هذه الاختبارات تحرس أن ما تكتبه الخدمة يحقّقها **دائماً** — لأن اختبارات
 * e2e كانت تبني المخطط بـ`db push` الذي لا يعرف قيود CHECK، فمرّ عيبٌ أسقط
 * إصدار كل فاتورة عليها خصم في الإنتاج (2026-09-14).
 */

function payment(overrides: Record<string, unknown>): Payment {
  return {
    id: 'pay-1',
    userId: 'user-1',
    amount: '100.00',
    originalAmount: null,
    discountAmount: null,
    studentDiscountAmount: null,
    currency: 'SAR',
    paidAt: new Date('2026-09-11T19:38:25.928Z'),
    ...overrides,
  } as unknown as Payment;
}

function buildService() {
  const create = vi.fn().mockImplementation(({ data }) => Promise.resolve(data));
  const prisma = {
    invoice: {
      findUnique: vi.fn().mockResolvedValue(null),
      count: vi.fn().mockResolvedValue(0),
      create,
    },
    user: {
      findUnique: vi.fn().mockResolvedValue({ fullName: 'طالب', email: 's@example.com' }),
    },
  };
  const settings = { get: vi.fn().mockResolvedValue('إترا') };
  const service = new InvoicesService(prisma as never, settings as never);
  return { service, create };
}

async function issued(overrides: Record<string, unknown>) {
  const { service, create } = buildService();
  await service.issueForPayment(payment(overrides));
  const data = create.mock.calls[0]![0].data;
  return {
    subtotal: data.subtotal as number,
    discountAmount: data.discountAmount as number,
    total: data.total as number,
  };
}

/** نفس صيغة القيد في القاعدة: round(subtotal − discount, 2) = round(total, 2). */
function satisfiesConstraint(n: { subtotal: number; discountAmount: number; total: number }) {
  return Math.round((n.subtotal - n.discountAmount) * 100) === Math.round(n.total * 100);
}

describe('InvoicesService.issueForPayment — أرقام الفاتورة', () => {
  it('includes a gateway waiver in invoice discount while leaving the coupon ledger separate', async () => {
    const n = await issued({
      amount: '0.00', originalAmount: '1.00', discountAmount: '0.50',
      metadata: { gatewayWaived: true, waivedAmount: 0.5 },
    });
    expect(n).toEqual({ subtotal: 1, discountAmount: 1, total: 0 });
    expect(satisfiesConstraint(n)).toBe(true);
  });

  it('does not double-count a waiver already included in a legacy discount', async () => {
    const n = await issued({
      amount: '0.00', originalAmount: '1.00', discountAmount: '1.00',
      metadata: { gatewayWaived: true, waivedAmount: 0.5 },
    });
    expect(n).toEqual({ subtotal: 1, discountAmount: 1, total: 0 });
  });

  it('بلا خصم: المجموع الفرعي يساوي الإجمالي', async () => {
    const n = await issued({ amount: '49.00' });
    expect(n).toEqual({ subtotal: 49, discountAmount: 0, total: 49 });
    expect(satisfiesConstraint(n)).toBe(true);
  });

  it('خصم طالب وحده (دفعة الإنتاج 8bab66b8): ١٠٠ − ٢٠ = ٨٠', async () => {
    const n = await issued({ amount: '80.00', originalAmount: '100.00', studentDiscountAmount: '20.00' });
    expect(n).toEqual({ subtotal: 100, discountAmount: 20, total: 80 });
    expect(satisfiesConstraint(n)).toBe(true);
  });

  it('كوبون وحده (دفعة الإنتاج 30d81225): ٥ − ٢٫٥ = ٢٫٥', async () => {
    const n = await issued({ amount: '2.50', originalAmount: '5.00', discountAmount: '2.50' });
    expect(n).toEqual({ subtotal: 5, discountAmount: 2.5, total: 2.5 });
    expect(satisfiesConstraint(n)).toBe(true);
  });

  it('الخصمان معاً يُجمعان في سطر خصم واحد بلا كسور عائمة', async () => {
    const n = await issued({
      amount: '70.10',
      originalAmount: '100.00',
      discountAmount: '10.20',
      studentDiscountAmount: '19.70',
    });
    expect(n).toEqual({ subtotal: 100, discountAmount: 29.9, total: 70.1 });
    expect(satisfiesConstraint(n)).toBe(true);
  });

  it('خصم بلا سعر قائمة محفوظ (دفعات قديمة): المجموع الفرعي يُشتقّ ولا يُنسخ من الإجمالي', async () => {
    const n = await issued({ amount: '300.00', discountAmount: '100.00' });
    expect(n).toEqual({ subtotal: 400, discountAmount: 100, total: 300 });
    expect(satisfiesConstraint(n)).toBe(true);
  });

  it('سعر قائمة لا يتّسق مع الخصم والمدفوع: الفاتورة تبقى متّسقة مع ما دُفع فعلاً', async () => {
    const n = await issued({ amount: '80.00', originalAmount: '120.00', studentDiscountAmount: '20.00' });
    expect(n.total).toBe(80);
    expect(satisfiesConstraint(n)).toBe(true);
  });
});
