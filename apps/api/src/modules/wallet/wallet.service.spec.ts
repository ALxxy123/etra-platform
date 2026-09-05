import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WalletService } from './wallet.service';

/**
 * محفظة المرشد.
 *
 * الخطر الأول هنا مالي: **الـwebhook يُعاد إرساله**، وقيدٌ بلا حارس يدفع
 * للمرشد مرّتين عن بيعة واحدة — خطأ لا يُكتشف إلا بمراجعة يدوية.
 */

type TxnRow = { walletId: string; type: string; referenceId: string | null };

function uniqueViolation() {
  // شكل خطأ Prisma لا صنفه: `instanceof` يسقط بين نسخ العميل.
  return Object.assign(new Error('Unique constraint failed'), {
    code: 'P2002',
  });
}

function makePrisma() {
  const rows: TxnRow[] = [];
  const balance = { value: 0 };

  const create = vi.fn(({ data }: { data: TxnRow & { amount: number } }) => {
    // القاعدة هي الحارس: التكرار يُرفض هنا لا في الشيفرة.
    const clash = rows.some(
      (row) =>
        row.walletId === data.walletId &&
        row.type === data.type &&
        row.referenceId === data.referenceId,
    );
    if (clash) throw uniqueViolation();
    rows.push({
      walletId: data.walletId,
      type: data.type,
      referenceId: data.referenceId,
    });
    return Promise.resolve({ id: `txn-${rows.length}`, ...data });
  });

  const update = vi.fn(
    ({
      data,
    }: {
      data: { balance: { increment?: number; decrement?: number } };
    }) => {
      balance.value += data.balance.increment ?? 0;
      balance.value -= data.balance.decrement ?? 0;
      return Promise.resolve({ balance: balance.value });
    },
  );

  const tx = {
    walletTransaction: { create },
    wallet: { update },
  };

  return {
    balance,
    rows,
    create,
    update,
    client: {
      wallet: {
        findUnique: vi.fn().mockResolvedValue({ id: 'w1', userId: 'mentor-1' }),
        upsert: vi.fn().mockResolvedValue({ id: 'w1', userId: 'mentor-1' }),
        create: vi.fn(),
        update,
      },
      walletTransaction: {
        create,
        findMany: vi.fn(),
        findFirst: vi.fn(({ where }) =>
          Promise.resolve(
            rows.find(
              (row) =>
                row.walletId === where.walletId &&
                row.type === where.type &&
                row.referenceId === where.referenceId,
            ) ?? null,
          ),
        ),
      },
      $transaction: vi.fn((run: (t: typeof tx) => unknown) => run(tx)),
    },
  };
}

describe('WalletService', () => {
  let prisma: ReturnType<typeof makePrisma>;
  let wallet: WalletService;

  beforeEach(() => {
    prisma = makePrisma();
    wallet = new WalletService(prisma.client as never);
  });

  it('credits the mentor share once and moves the balance with it', async () => {
    await wallet.creditMentorShare({
      mentorId: 'mentor-1',
      paymentId: 'pay-1',
      amount: 120,
    });

    expect(prisma.rows).toHaveLength(1);
    expect(prisma.balance.value).toBe(120);
  });

  it('never pays twice for a repeated webhook', async () => {
    const credit = () =>
      wallet.creditMentorShare({
        mentorId: 'mentor-1',
        paymentId: 'pay-1',
        amount: 120,
      });

    await credit();
    await credit();
    await credit();

    // ثلاث محاولات، قيد واحد، ورصيد واحد.
    expect(prisma.rows).toHaveLength(1);
    expect(prisma.balance.value).toBe(120);
  });

  it('reverses a refund without erasing the original entry', async () => {
    await wallet.creditMentorShare({
      mentorId: 'mentor-1',
      paymentId: 'pay-1',
      amount: 120,
    });
    await wallet.reverseMentorShare({
      mentorId: 'mentor-1',
      paymentId: 'pay-1',
      amount: 120,
    });

    /*
     * قيدان لا صفر: السجلّ المالي يُقرأ تاريخاً، ومحو ما حدث يجعل الرصيد غير
     * قابل للتفسير. ولهذا كان قيد التفرّد ثلاثياً بالنوع.
     */
    expect(prisma.rows.map((row) => row.type)).toEqual(['CREDIT', 'DEBIT']);
    expect(prisma.balance.value).toBe(0);
  });

  it('does not reverse twice for a repeated refund event', async () => {
    await wallet.creditMentorShare({
      mentorId: 'mentor-1',
      paymentId: 'pay-1',
      amount: 120,
    });
    const reverse = () =>
      wallet.reverseMentorShare({
        mentorId: 'mentor-1',
        paymentId: 'pay-1',
        amount: 120,
      });

    await reverse();
    await reverse();

    expect(prisma.balance.value).toBe(0);
  });

  it('does not debit a share that was never credited', async () => {
    await wallet.reverseMentorShare({
      mentorId: 'mentor-1',
      paymentId: 'pay-1',
      amount: 120,
    });
    expect(prisma.rows).toEqual([]);
    expect(prisma.balance.value).toBe(0);
  });

  it('writes nothing for a zero, negative, or unreadable share', async () => {
    for (const amount of [0, -50, Number.NaN, Number.POSITIVE_INFINITY]) {
      await wallet.creditMentorShare({
        mentorId: 'mentor-1',
        paymentId: `pay-${amount}`,
        amount,
      });
    }

    // قيد بصفر يملأ السجلّ بضجيج، والسالب ليس دخلاً.
    expect(prisma.rows).toHaveLength(0);
    expect(prisma.balance.value).toBe(0);
  });

  it('lets a real database failure surface instead of swallowing it', async () => {
    prisma.create.mockImplementationOnce(() => {
      throw new Error('connection lost');
    });

    // ابتلاع كل خطأ يجعل حصّة ضائعة تبدو قيداً ناجحاً.
    await expect(
      wallet.creditMentorShare({
        mentorId: 'mentor-1',
        paymentId: 'pay-9',
        amount: 10,
      }),
    ).rejects.toThrow('connection lost');
  });
});
