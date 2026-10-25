import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { ADJUSTMENT_LABELS, type AdjustmentKind } from './student-wallet.types';

const text = (value: bigint | null | undefined) => (value ?? 0n).toString();

/**
 * Accounting foundation of the wallet reports centre (docs/wallet/reports-center.md).
 * Every figure comes from the ledger: the account projection (kept equal to the postings by
 * triggers), the postings themselves, lots, holds and awards. "Now" and "period" are kept
 * apart: liabilities are a snapshot, activity is a sum of journals in [from, to).
 */
@Injectable()
export class StudentWalletReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async liabilities() {
    const asOf = new Date().toISOString();
    const rows = await this.prisma.studentWalletAccount.groupBy({ by: ['category', 'bucket'], where: { category: { not: 'PLATFORM' } }, _sum: { balanceMinor: true } });
    const sum = (filter: (row: typeof rows[number]) => boolean) => rows.filter(filter).reduce((total, row) => total + (row._sum.balanceMinor ?? 0n), 0n);
    const [withBalance] = await this.prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*)::bigint AS count FROM (
        SELECT "walletId" FROM student_wallet_accounts WHERE category <> 'PLATFORM' GROUP BY "walletId" HAVING sum("balanceMinor") > 0) w`;
    const recovery = await this.prisma.studentWalletCashbackAward.aggregate({ _sum: { recoveryMinor: true } });
    const holds = await this.prisma.studentWalletHold.aggregate({ where: { status: 'RESERVED' }, _sum: { amountMinor: true }, _count: true });
    return {
      asOf, currency: 'SAR',
      totals: {
        totalMinor: text(sum(() => true)), availableMinor: text(sum(row => row.bucket === 'AVAILABLE')),
        reservedMinor: text(sum(row => row.bucket === 'RESERVED')), pendingMinor: text(sum(row => row.bucket === 'PENDING')),
      },
      byCategory: (['PROMOTIONAL', 'COMPENSATION', 'REFUND'] as const).map(category => ({
        category,
        availableMinor: text(sum(row => row.category === category && row.bucket === 'AVAILABLE')),
        reservedMinor: text(sum(row => row.category === category && row.bucket === 'RESERVED')),
        pendingMinor: text(sum(row => row.category === category && row.bucket === 'PENDING')),
      })),
      walletCount: await this.prisma.studentWallet.count(),
      walletsWithBalance: Number(withBalance?.count ?? 0n),
      /** Spent rewards whose purchase was later refunded: not a balance, not a debt on the student. */
      rewardRecoveryMinor: text(recovery._sum.recoveryMinor),
      unresolvedHolds: { count: holds._count, amountMinor: text(holds._sum.amountMinor) },
    };
  }

  async activity(fromText?: string, toText?: string) {
    const from = fromText ? new Date(fromText) : new Date(Date.now() - 30 * 86_400_000);
    const to = toText ? new Date(toText) : new Date();
    if (!Number.isFinite(+from) || !Number.isFinite(+to) || from >= to || +to - +from > 366 * 86_400_000) throw new BadRequestException('INVALID_PERIOD');
    const byType = await this.prisma.studentWalletJournal.groupBy({ by: ['type'], where: { createdAt: { gte: from, lt: to } }, _sum: { amountMinor: true, signedAmountMinor: true }, _count: true });
    // Individual adjustments and campaign grants both post ADJUSTMENT_* journals; listing both
    // keeps the breakdown summing to adminCreditsMinor/adminDebitsMinor.
    const adjustments = await this.prisma.$queryRaw<{ source: string; kind: string; direction: string; count: bigint; amount: bigint | null }[]>`
      SELECT 'ADJUSTMENT' AS source, a.kind, a.direction, count(*)::bigint AS count, sum(j."amountMinor")::bigint AS amount
      FROM student_wallet_adjustments a JOIN student_wallet_journals j ON j.id = a."journalId"
      WHERE j."createdAt" >= ${from} AND j."createdAt" < ${to} GROUP BY a.kind, a.direction
      UNION ALL
      SELECT 'GRANT' AS source, g.kind, 'CREDIT' AS direction, count(*)::bigint AS count, sum(j."amountMinor")::bigint AS amount
      FROM student_wallet_grant_recipients r JOIN student_wallet_grants g ON g.id = r."grantId" JOIN student_wallet_journals j ON j.id = r."journalId"
      WHERE j."createdAt" >= ${from} AND j."createdAt" < ${to} GROUP BY g.kind`;
    const total = (types: string[]) => byType.filter(row => types.includes(row.type)).reduce((sum, row) => sum + (row._sum.amountMinor ?? 0n), 0n);
    return {
      from: from.toISOString(), to: to.toISOString(), currency: 'SAR',
      cashbackGrantedMinor: text(total(['CASHBACK'])),
      cashbackWithdrawnMinor: text(total(['CASHBACK_REVERSAL', 'RECOVERY_SETTLEMENT'])),
      spentMinor: text(total(['PURCHASE', 'CAPTURE'])),
      refundedToWalletMinor: text(total(['REFUND'])),
      adminCreditsMinor: text(total(['ADJUSTMENT_CREDIT'])),
      adminDebitsMinor: text(total(['ADJUSTMENT_DEBIT'])),
      netMinor: text(byType.reduce((sum, row) => sum + (row._sum.signedAmountMinor ?? 0n), 0n)),
      byType: byType.map(row => ({ type: row.type, count: row._count, amountMinor: text(row._sum.amountMinor), netMinor: text(row._sum.signedAmountMinor) })),
      adminAdjustments: adjustments.map(row => ({ source: row.source, kind: row.kind, label: ADJUSTMENT_LABELS[row.kind as AdjustmentKind] ?? row.kind,
        direction: row.direction, count: Number(row.count), amountMinor: text(row.amount) })),
    };
  }

  /**
   * Ledger-wide consistency checks. Each returns the offending ids (first 20) so a finance
   * reviewer can open them; nothing is corrected automatically.
   */
  async reconciliation() {
    const ids = (rows: { id: string }[]) => rows.map(row => row.id);
    const check = async (key: string, title: string, query: Prisma.Sql) => {
      const rows = await this.prisma.$queryRaw<{ id: string }[]>(query);
      return { key, title, count: rows.length, sample: ids(rows).slice(0, 20) };
    };
    const checks = await Promise.all([
      check('PROJECTION_DRIFT', 'رصيد حساب لا يساوي مجموع ترحيلاته', Prisma.sql`
        SELECT a.id::text AS id FROM student_wallet_accounts a
        LEFT JOIN (SELECT "accountId", sum("creditMinor" - "debitMinor") AS s FROM student_wallet_postings GROUP BY "accountId") p ON p."accountId" = a.id
        WHERE a."balanceMinor" <> COALESCE(p.s, 0) LIMIT 200`),
      check('UNBALANCED_JOURNAL', 'قيد غير متوازن', Prisma.sql`
        SELECT "journalId"::text AS id FROM student_wallet_postings GROUP BY "journalId" HAVING sum("creditMinor" - "debitMinor") <> 0 LIMIT 200`),
      check('LOTS_DRIFT', 'دفعات الرصيد لا تطابق الحسابات', Prisma.sql`
        SELECT a.id::text AS id FROM student_wallet_accounts a
        WHERE a.category <> 'PLATFORM' AND a."balanceMinor" <> COALESCE((SELECT sum(CASE a.bucket WHEN 'AVAILABLE' THEN l."availableMinor" WHEN 'RESERVED' THEN l."reservedMinor" ELSE l."pendingMinor" END)
          FROM student_wallet_lots l WHERE l."walletId" = a."walletId" AND l.category = a.category), 0) LIMIT 200`),
      check('FUNDED_WITHOUT_DEBIT', 'طلب ممول بلا قيد صرف أو تحصيل', Prisma.sql`
        SELECT o.id::text AS id FROM student_wallet_orders o WHERE o.status IN ('FUNDED', 'REFUNDED', 'REFUND_CONFIRMED', 'REFUND_REQUESTED')
          AND NOT EXISTS (SELECT 1 FROM student_wallet_journals j WHERE j."sourceId" = o.id::text AND j.type IN ('PURCHASE', 'CAPTURE')) LIMIT 200`),
      check('PAID_WITHOUT_FUNDING', 'دفعة مدفوعة لطلب محفظة غير ممول', Prisma.sql`
        SELECT p.id::text AS id FROM payments p JOIN student_wallet_orders o ON o."paymentId" = p.id
        WHERE p.status = 'PAID' AND o.status <> 'FUNDED' LIMIT 200`),
      check('REFUND_WITHOUT_WALLET_RETURN', 'استرداد لطلب محفظة بلا إعادة حصة المحفظة', Prisma.sql`
        SELECT p.id::text AS id FROM payments p JOIN student_wallet_orders o ON o."paymentId" = p.id
        WHERE p.status = 'REFUNDED' AND p."settlementPending" = false AND o.status IN ('FUNDED', 'REFUNDED') AND o."walletMinor" > 0
          AND NOT EXISTS (SELECT 1 FROM student_wallet_journals j WHERE j.type = 'REFUND' AND j."sourceId" = 'refund:' || o.id::text || ':full') LIMIT 200`),
      check('HOLD_ON_SETTLED_PAYMENT', 'حجز قائم لدفعة مسوّاة', Prisma.sql`
        SELECT h.id::text AS id FROM student_wallet_holds h JOIN student_wallet_orders o ON o."holdId" = h.id JOIN payments p ON p.id = o."paymentId"
        WHERE h.status = 'RESERVED' AND p.status IN ('PAID', 'REFUNDED') AND o.status <> 'REFUND_REVIEW' LIMIT 200`),
      check('LATE_PAYMENT_CASE', 'دفع خارجي متأخر بانتظار قرار', Prisma.sql`
        SELECT id::text AS id FROM payments WHERE metadata ? 'walletSettlementReviewAt' AND status NOT IN ('PAID', 'REFUNDED') LIMIT 200`),
      check('REFUND_BEFORE_SETTLEMENT', 'استرداد وصل قبل التأكيد وحجزه قائم', Prisma.sql`
        SELECT p.id::text AS id FROM payments p JOIN student_wallet_orders o ON o."paymentId" = p.id
        WHERE p.metadata ? 'refundedBeforeSettlementAt' AND o.status = 'REFUND_REVIEW' LIMIT 200`),
      check('GATEWAY_REFUND_UNSYNCED', 'استرداد جزئي لم يُزامَن مع المكافأة', Prisma.sql`
        SELECT id::text AS id FROM payments WHERE metadata ? 'gatewayRefundSyncNeededAt' LIMIT 200`),
      check('FROZEN_WALLET', 'محفظة مجمّدة', Prisma.sql`SELECT id::text AS id FROM student_wallets WHERE status = 'FROZEN' LIMIT 200`),
    ]);
    // Integrity failures mean the ledger itself is wrong; the rest are open cases awaiting a decision.
    const integrity = new Set(['PROJECTION_DRIFT', 'UNBALANCED_JOURNAL', 'LOTS_DRIFT', 'FUNDED_WITHOUT_DEBIT', 'PAID_WITHOUT_FUNDING', 'REFUND_WITHOUT_WALLET_RETURN', 'HOLD_ON_SETTLED_PAYMENT']);
    return {
      asOf: new Date().toISOString(),
      ledgerIntact: checks.filter(item => integrity.has(item.key)).every(item => item.count === 0),
      checks: checks.map(item => ({ ...item, severity: integrity.has(item.key) ? 'INTEGRITY' : 'OPEN_CASE' })),
    };
  }
}
