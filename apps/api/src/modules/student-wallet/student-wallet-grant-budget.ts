import type { WalletTx } from './student-wallet.types';

export const DAILY_ADJUSTMENT_LIMIT_MINOR = 50_000n;
export const MAX_ADJUSTMENT_MINOR = 100_000n;

export function riyadhDayStart(now = Date.now()) {
  const day = new Date(now + 3 * 3_600_000);
  day.setUTCHours(0, 0, 0, 0);
  day.setTime(+day - 3 * 3_600_000);
  return day;
}

/** Caller holds the requester advisory lock before reserving more budget.
 * Budget = money posted today + every unpaid approved recipient, including those
 * reserved on previous days. Completing yesterday's campaign today cannot erase
 * today's payouts from the limit, nor count one payout twice. A cancelled remainder
 * releases only the reservation for money that was never posted.
 */
export async function adjustmentBudgetUsed(tx: WalletTx, requestedById: string) {
  const day = riyadhDayStart();
  const [single, campaigns] = await Promise.all([
    tx.studentWalletAdjustment.aggregate({ where: { requestedById, status: 'APPROVED', approvedAt: { gte: day } }, _sum: { amountMinor: true } }),
    tx.$queryRaw<Array<{ amount: bigint }>>`SELECT COALESCE(sum(g."amountMinor"),0)::bigint AS amount
      FROM student_wallet_grants g JOIN student_wallet_grant_recipients r ON r."grantId"=g.id
      WHERE g."requestedById"=${requestedById}::uuid AND g."approvedAt" IS NOT NULL
      AND (r.status IN ('PENDING','REVIEW') OR (r.status='COMPLETED' AND r."completedAt">=${day}))`,
  ]);
  return (single._sum.amountMinor ?? 0n) + (campaigns[0]?.amount ?? 0n);
}
