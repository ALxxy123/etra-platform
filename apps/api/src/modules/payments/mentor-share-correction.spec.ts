import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { PaymentsService } from './payments.service';

/**
 * تصحيح حصة مرشد حُفظت على قيمة البيع في دفعة محفظة (قبل 1.85.0).
 * قاعدة وهمية في الذاكرة تحاكي القيدين الحاسمين في القاعدة الحقيقية:
 * فرادة `(walletId, type, referenceId)` في الدفتر، وتحديث مشروط بالحصة القديمة.
 */
function harness(overrides: { payment?: Record<string, unknown>; orderStatus?: string; credited?: boolean } = {}) {
  const payment: Record<string, unknown> = {
    id: 'pay-1',
    status: 'PAID',
    earningMentorId: 'mentor-1',
    settlementPending: false,
    amount: new Prisma.Decimal('11.56'),
    mentorShareAmount: new Prisma.Decimal('16.00'),
    mentorSharePctSnapshot: new Prisma.Decimal('40'),
    metadata: { studentWalletOrderId: 'order-1' },
    ...overrides.payment,
  };
  const wallet = { id: 'wallet-1', userId: 'mentor-1', balance: new Prisma.Decimal('16.00') };
  const ledger: Array<{ walletId: string; type: string; amount: Prisma.Decimal; referenceId: string }> =
    overrides.credited === false
      ? []
      : [{ walletId: wallet.id, type: 'CREDIT', amount: new Prisma.Decimal('16.00'), referenceId: 'pay-1' }];

  const db = {
    payment: {
      findUnique: async () => ({ ...payment }),
      updateMany: async ({ where, data }: { where: { mentorShareAmount: Prisma.Decimal }; data: Record<string, unknown> }) => {
        if (!new Prisma.Decimal(payment.mentorShareAmount as Prisma.Decimal).equals(where.mentorShareAmount)) return { count: 0 };
        Object.assign(payment, data, { mentorShareAmount: new Prisma.Decimal(data.mentorShareAmount as string) });
        return { count: 1 };
      },
    },
    studentWalletOrder: {
      findUnique: async () => ({ externalMinor: 1156n, status: overrides.orderStatus ?? 'FUNDED' }),
    },
    wallet: {
      findUnique: async () => wallet,
      update: async ({ data }: { data: { balance: { decrement: string } } }) => {
        wallet.balance = wallet.balance.minus(data.balance.decrement);
        return wallet;
      },
    },
    walletTransaction: {
      findFirst: async ({ where }: { where: { type: string; referenceId: string } }) =>
        ledger.find((e) => e.type === where.type && e.referenceId === where.referenceId) ?? null,
      create: async ({ data }: { data: { walletId: string; type: string; amount: string; referenceId: string } }) => {
        if (ledger.some((e) => e.walletId === data.walletId && e.type === data.type && e.referenceId === data.referenceId)) {
          throw Object.assign(new Error('unique'), { code: 'P2002' });
        }
        const entry = { ...data, amount: new Prisma.Decimal(data.amount) };
        ledger.push(entry);
        return entry;
      },
    },
  };
  const prisma = { ...db, $transaction: async (run: (tx: typeof db) => Promise<unknown>) => run(db) };
  const lock = { run: (_id: string, run: () => Promise<unknown>) => run() };
  const service = new PaymentsService(
    prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never,
    {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never,
    lock as never, {} as never,
  );
  const net = () => ledger.reduce((sum, e) => (e.type === 'CREDIT' ? sum.plus(e.amount) : sum.minus(e.amount)), new Prisma.Decimal(0));
  return { service, payment, wallet, ledger, net };
}

describe('correctWalletMentorShare', () => {
  it('يخفّض الحصة إلى ٤٫٦٢ ويخصم ١١٫٣٨ من محفظة المرشد بقيد مستقل', async () => {
    const h = harness();
    await expect(h.service.correctWalletMentorShare('pay-1', 'admin-1')).resolves.toMatchObject({
      corrected: true, mentorShareAmount: '4.62', overpaid: '11.38',
    });
    expect(h.payment.mentorShareAmount!.toString()).toBe('4.62');
    expect(h.wallet.balance.toString()).toBe('4.62');
    expect(h.net().toString()).toBe('4.62');
    expect(h.ledger.at(-1)).toMatchObject({ type: 'DEBIT', referenceId: 'mentor-share-correction:pay-1' });
    expect((h.payment.metadata as Record<string, unknown>).mentorShareCorrection).toMatchObject({
      from: '16.00', to: '4.62', rule: 'cash-only', actorId: 'admin-1',
    });
  });

  it('متكرّر الأمان: الطلب الثاني لا يخصم مرة أخرى', async () => {
    const h = harness();
    await h.service.correctWalletMentorShare('pay-1', 'admin-1');
    await expect(h.service.correctWalletMentorShare('pay-1', 'admin-1')).resolves.toMatchObject({ corrected: false });
    expect(h.wallet.balance.toString()).toBe('4.62');
    expect(h.ledger).toHaveLength(2);
  });

  it('عكس الحصة عند استرداد لاحق يصفّي الدفتر صفراً (مرجع الاسترداد غير محجوز)', async () => {
    const h = harness();
    await h.service.correctWalletMentorShare('pay-1', 'admin-1');
    // ما يقيّده `reverseMentorShare`: DEBIT بمرجع الدفعة وبالحصة المحفوظة (المصحَّحة).
    h.ledger.push({ walletId: 'wallet-1', type: 'DEBIT', amount: new Prisma.Decimal(h.payment.mentorShareAmount!.toString()), referenceId: 'pay-1' });
    expect(h.net().isZero()).toBe(true);
  });

  it('بلا قيد إيداع بعد: تُصحَّح الدفعة وحدها ولا يُخصم من المحفظة', async () => {
    const h = harness({ credited: false });
    await h.service.correctWalletMentorShare('pay-1', 'admin-1');
    expect(h.payment.mentorShareAmount!.toString()).toBe('4.62');
    expect(h.ledger).toHaveLength(0);
    expect(h.wallet.balance.toString()).toBe('16');
  });

  it.each([
    [{ payment: { status: 'REFUNDED' } }, 'PAYMENT_NOT_PAID'],
    [{ payment: { settlementPending: true } }, 'SETTLEMENT_PENDING'],
    [{ payment: { metadata: { gatewayRefundedMinor: '500' } } }, 'REFUND_IN_PROGRESS'],
    [{ orderStatus: 'REFUND_REQUESTED' }, 'WALLET_ORDER_NOT_FUNDED'],
  ])('يرفض حين يملك مسارٌ آخر الحصة: %o', async (overrides, code) => {
    const h = harness(overrides);
    await expect(h.service.correctWalletMentorShare('pay-1', 'admin-1')).rejects.toThrow(code);
    expect(h.ledger).toHaveLength(1);
    expect(h.payment.mentorShareAmount!.toString()).toBe('16');
  });
});
