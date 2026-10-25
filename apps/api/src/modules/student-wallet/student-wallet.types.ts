import type { Prisma } from '@prisma/client';

export type WalletTx = Prisma.TransactionClient;
export type Minor = string | bigint;
export type WalletCategory = 'PROMOTIONAL' | 'COMPENSATION' | 'REFUND';
export const ADJUSTMENT_KINDS = ['GIFT', 'COMPETITION', 'COMPENSATION', 'SPECIAL', 'SETTLEMENT'] as const;
export type AdjustmentKind = typeof ADJUSTMENT_KINDS[number];
/** What the student reads. The admin's free-text reason never reaches the student. */
export const ADJUSTMENT_LABELS: Record<AdjustmentKind, string> = {
  GIFT: 'هدية من إدارة إترا',
  COMPETITION: 'جائزة مسابقة إترا',
  COMPENSATION: 'تعويض من إدارة إترا',
  SPECIAL: 'مكافأة خاصة من إترا',
  SETTLEMENT: 'تسوية رصيد معتمدة',
};
/** Fallback text when a journal carries only its type code. */
export const JOURNAL_LABELS: Record<string, string> = {
  PURCHASE: 'شراء معسكر من المحفظة',
  HOLD: 'حجز رصيد لطلب قيد الدفع',
  CAPTURE: 'استخدام الرصيد في شراء معسكر',
  RELEASE: 'إعادة رصيد محجوز',
  CASHBACK: 'كاش باك بعد شراء معسكر',
  CASHBACK_AVAILABLE: 'أصبحت المكافأة متاحة للاستخدام',
  CASHBACK_REVERSAL: 'إلغاء مكافأة مرتبطة بعملية شراء مسترجعة',
  RECOVERY_SETTLEMENT: 'تسوية مكافأة معكوسة',
  REFUND: 'استرجاع رصيد عملية شراء',
  ADJUSTMENT_CREDIT: 'رصيد مضاف من إدارة إترا',
  ADJUSTMENT_DEBIT: 'تسوية رصيد معتمدة',
};
/** Category an adjustment kind may fund; SETTLEMENT corrects either. */
export function adjustmentCategoryAllowed(kind: AdjustmentKind, category: WalletCategory): boolean {
  if (category === 'REFUND') return false;
  if (kind === 'SETTLEMENT') return true;
  return kind === 'COMPENSATION' ? category === 'COMPENSATION' : category === 'PROMOTIONAL';
}
export interface WalletCommand {
  userId: string;
  businessKey: string;
  sourceId: string;
  reason?: string;
}
export interface AmountCommand extends WalletCommand { amountMinor: Minor }
export interface HoldCommand extends WalletCommand { holdId: string }
export interface WalletHistoryQuery {
  cursor?: string;
  limit?: number;
  type?: string;
  from?: string;
  to?: string;
  q?: string;
}
export interface WalletResult {
  journalId: string;
  amountMinor: string;
  holdId?: string;
}

/** At most 1 billion SAR per command; strict text boundary, never floats. */
export function minor(value: Minor, allowZero = false): bigint {
  const text = String(value);
  if (!/^(0|[1-9]\d{0,11})$/.test(text)) throw new Error('INVALID_MINOR_AMOUNT');
  const result = BigInt(text);
  if ((!allowZero && result === 0n) || result > 100_000_000_000n)
    throw new Error('INVALID_MINOR_AMOUNT');
  return result;
}

export function cashbackMinor(external: Minor, rateBps: number, cap?: Minor): bigint {
  if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10_000)
    throw new Error('INVALID_CASHBACK_RATE');
  const result = minor(external, true) * BigInt(rateBps) / 10_000n;
  return cap === undefined || result <= minor(cap, true) ? result : minor(cap, true);
}
