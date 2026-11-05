import type { WalletTx } from './student-wallet.types';

/** Requester daily limit in SAR (e.g. "30000" or "25350.50"). Defaults to 500 SAR. */
export function parseDailyLimitMinor(raw = process.env.WALLET_DAILY_ADJUSTMENT_LIMIT_SAR) {
  if (raw === undefined || raw.trim() === '') return 50_000n;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw.trim());
  if (!match) throw new Error(`WALLET_DAILY_ADJUSTMENT_LIMIT_SAR must be a positive SAR amount, got "${raw}"`);
  const [, riyals = '0', halalas = ''] = match;
  const minor = BigInt(riyals) * 100n + BigInt(halalas.padEnd(2, '0'));
  if (minor <= 0n) throw new Error('WALLET_DAILY_ADJUSTMENT_LIMIT_SAR must be greater than zero');
  return minor;
}

export const DAILY_ADJUSTMENT_LIMIT_MINOR = parseDailyLimitMinor();
export const MAX_ADJUSTMENT_MINOR = 100_000n;

/** Opt-in (WALLET_ALLOW_SELF_APPROVAL=true): an admin may approve credits they requested.
 * Off by default, so an independent second approver stays required. Beneficiaries can
 * never approve money paid to themselves, whatever this switch says.
 */
export function selfApprovalAllowed() {
  return process.env.WALLET_ALLOW_SELF_APPROVAL?.trim().toLowerCase() === 'true';
}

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
