/** Exact SAR calculations. Never pass provider Number amounts into this module. */
export const MAX_WALLET_MINOR = 9_223_372_036_854_775_807n;

function assertMinor(value: bigint, label = 'amount'): void {
  if (typeof value !== 'bigint' || value < 0n || value > MAX_WALLET_MINOR) {
    throw new RangeError(`${label} must be a non-negative signed BIGINT amount`);
  }
}

function assertBps(bps: number): void {
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) {
    throw new RangeError('rateBps must be an integer from 0 to 10000');
  }
}

/** Canonical integer JSON input; the default accepts positive amounts only. */
export function parseMinor(input: string, allowZero = false): bigint {
  if (typeof input !== 'string' || input.length > 19 || !/^(0|[1-9]\d*)$/.test(input)) {
    throw new RangeError('amountMinor must be a canonical integer string');
  }
  const value = BigInt(input);
  assertMinor(value);
  if (!allowZero && value === 0n) throw new RangeError('amountMinor must be positive');
  return value;
}

/** Converts Decimal.toString() values without binary floating point or rounding. */
export function decimalSarToMinor(value: string): bigint {
  if (typeof value !== 'string' || value.length > 22 || !/^(0|[1-9]\d*)(?:\.\d{1,2})?$/.test(value)) {
    throw new RangeError('SAR must be a non-negative decimal string with at most two decimal places');
  }
  const [whole = '0', fraction = ''] = value.split('.');
  const minor = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  assertMinor(minor);
  return minor;
}

/**
 * حصة المرشد على النقد الذي دفعه العميل فعلاً (بوابة/تحويل)، لا على ما خُصم
 * من رصيد المحفظة. رصيد المحفظة تمويل من المنصة (كاش باك)، فاحتسابه للمرشد
 * يجعل المنصة تدفع له أكثر ممّا وصلها. يعيد ريالاً مقرّباً لأقرب هللة.
 */
export function mentorShareOnCash(externalMinor: bigint, sharePct: number | null): number | null {
  if (sharePct === null) return null;
  assertMinor(externalMinor, 'externalMinor');
  if (!Number.isFinite(sharePct) || sharePct < 0 || sharePct > 100) {
    throw new RangeError('sharePct must be between 0 and 100');
  }
  return Math.round((Number(externalMinor) * sharePct) / 100) / 100;
}

/**
 * فرق حصة المرشد المحفوظة عن القاعدة (النسبة × النقد المدفوع). دفعات المحفظة
 * قبل 1.85.0 حُفظت حصّتها على قيمة البيع كاملة، فتزيد على الصحيح.
 * يعيد `null` حين لا فرق أو لا حصة أصلاً.
 */
export function mentorShareDrift(input: {
  storedShare: string | null;
  sharePct: string | null;
  externalMinor: bigint;
}): { storedMinor: bigint; expectedMinor: bigint; overpaidMinor: bigint } | null {
  if (input.storedShare === null || input.sharePct === null) return null;
  const expected = mentorShareOnCash(input.externalMinor, Number(input.sharePct));
  if (expected === null) return null;
  const storedMinor = decimalSarToMinor(input.storedShare);
  const expectedMinor = decimalSarToMinor(expected.toFixed(2));
  if (storedMinor === expectedMinor) return null;
  return { storedMinor, expectedMinor, overpaidMinor: storedMinor - expectedMinor };
}

export function minorToDecimalSar(minor: bigint): string {
  assertMinor(minor);
  return `${minor / 100n}.${(minor % 100n).toString().padStart(2, '0')}`;
}

export interface FundingSplit {
  walletMinor: bigint;
  externalMinor: bigint;
}

export function splitFunding(totalMinor: bigint, availableMinor: bigint, useWallet: boolean, minimumExternalMinor = 0n): FundingSplit {
  assertMinor(totalMinor, 'totalMinor');
  assertMinor(availableMinor, 'availableMinor');
  assertMinor(minimumExternalMinor, 'minimumExternalMinor');
  if (typeof useWallet !== 'boolean') throw new TypeError('useWallet must be boolean');
  if (!useWallet) return { walletMinor: 0n, externalMinor: totalMinor };
  if (availableMinor >= totalMinor) return { walletMinor: totalMinor, externalMinor: 0n };
  const externalMinor = totalMinor - availableMinor;
  if (externalMinor >= minimumExternalMinor) return { walletMinor: availableMinor, externalMinor };
  if (minimumExternalMinor >= totalMinor) return { walletMinor: 0n, externalMinor: totalMinor };
  return { walletMinor: totalMinor - minimumExternalMinor, externalMinor: minimumExternalMinor };
}

export function cashbackAmount(eligibleExternalMinor: bigint, bps: number, capMinor?: bigint): bigint {
  assertMinor(eligibleExternalMinor, 'eligibleExternalMinor');
  assertBps(bps);
  if (capMinor !== undefined) assertMinor(capMinor, 'capMinor');
  const award = eligibleExternalMinor * BigInt(bps) / 10_000n;
  return capMinor !== undefined && capMinor < award ? capMinor : award;
}

/** Recompute the remaining entitlement, including its original cap, then take the difference. */
export function cumulativeCashbackReversal(
  originalEligibleMinor: bigint,
  cumulativeEligibleRefundedMinor: bigint,
  bps: number,
  capMinor?: bigint,
): bigint {
  assertMinor(originalEligibleMinor, 'originalEligibleMinor');
  assertMinor(cumulativeEligibleRefundedMinor, 'cumulativeEligibleRefundedMinor');
  if (cumulativeEligibleRefundedMinor > originalEligibleMinor) throw new RangeError('Refund exceeds original eligible funding');
  return cashbackAmount(originalEligibleMinor, bps, capMinor)
    - cashbackAmount(originalEligibleMinor - cumulativeEligibleRefundedMinor, bps, capMinor);
}

/**
 * Cumulative proportional targets. The indivisible penny goes to the source with
 * the larger remaining capacity (wallet wins ties). With exactly two sources this
 * allocation is monotone, conserves the total, and ends at the original funding.
 * Persist cumulative confirmed refunds and allocate only the target difference.
 */
export function cumulativeRefundAllocation(
  originalWalletMinor: bigint,
  originalExternalMinor: bigint,
  cumulativeRefundMinor: bigint,
): FundingSplit {
  assertMinor(originalWalletMinor, 'originalWalletMinor');
  assertMinor(originalExternalMinor, 'originalExternalMinor');
  assertMinor(cumulativeRefundMinor, 'cumulativeRefundMinor');
  const total = originalWalletMinor + originalExternalMinor;
  assertMinor(total, 'originalTotalMinor');
  if (cumulativeRefundMinor > total) throw new RangeError('Refund exceeds original order funding');
  if (total === 0n) return { walletMinor: 0n, externalMinor: 0n };
  let walletMinor = cumulativeRefundMinor * originalWalletMinor / total;
  let externalMinor = cumulativeRefundMinor * originalExternalMinor / total;
  if (walletMinor + externalMinor < cumulativeRefundMinor) {
    if (originalWalletMinor - walletMinor >= originalExternalMinor - externalMinor) walletMinor += 1n;
    else externalMinor += 1n;
  }
  return { walletMinor, externalMinor };
}

export function refundIncrement(
  originalWalletMinor: bigint,
  originalExternalMinor: bigint,
  previousCumulativeRefundMinor: bigint,
  nextCumulativeRefundMinor: bigint,
): FundingSplit {
  assertMinor(previousCumulativeRefundMinor, 'previousCumulativeRefundMinor');
  assertMinor(nextCumulativeRefundMinor, 'nextCumulativeRefundMinor');
  if (nextCumulativeRefundMinor < previousCumulativeRefundMinor) throw new RangeError('Cumulative refund must not decrease');
  const previous = cumulativeRefundAllocation(originalWalletMinor, originalExternalMinor, previousCumulativeRefundMinor);
  const next = cumulativeRefundAllocation(originalWalletMinor, originalExternalMinor, nextCumulativeRefundMinor);
  return { walletMinor: next.walletMinor - previous.walletMinor, externalMinor: next.externalMinor - previous.externalMinor };
}

export interface CashbackPolicyCandidate {
  id: string;
  version: string;
  scope: 'GENERAL' | 'PRODUCT' | 'EXCLUSION';
  /** Empty for GENERAL; empty EXCLUSION applies to every product. */
  productIds: readonly string[];
  priority: number;
  active: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  rateBps: number;
  capMinor?: bigint;
}

function validatePolicy(policy: CashbackPolicyCandidate): void {
  if (!Array.isArray(policy.productIds) || policy.productIds.length > 1000) throw new RangeError('At most 1000 product IDs may be evaluated');
  for (const identifier of [policy.id, policy.version, ...policy.productIds]) {
    if (typeof identifier !== 'string' || identifier.length === 0 || identifier.length > 128) {
      throw new RangeError('Policy identifiers must contain 1 to 128 characters');
    }
  }
  if (!['GENERAL', 'PRODUCT', 'EXCLUSION'].includes(policy.scope)
    || typeof policy.active !== 'boolean'
    || !Number.isSafeInteger(policy.priority)
    || policy.productIds.length > 1000
    || (policy.scope === 'GENERAL' && policy.productIds.length !== 0)
    || (policy.scope === 'PRODUCT' && policy.productIds.length === 0)) {
    throw new RangeError('Invalid cashback policy scope or priority');
  }
  assertBps(policy.rateBps);
  if (policy.capMinor !== undefined) assertMinor(policy.capMinor, 'capMinor');
  for (const date of [policy.startsAt, policy.endsAt]) {
    if (date !== null && (!(date instanceof Date) || !Number.isFinite(date.getTime()))) throw new RangeError('Invalid policy date');
  }
  if (policy.startsAt !== null && policy.endsAt !== null && policy.startsAt >= policy.endsAt) throw new RangeError('Policy end must follow its start');
}

/** No stacking: exclusion > product override > general; then priority, then stable ID/version. */
export function selectCashbackPolicy(
  policies: readonly CashbackPolicyCandidate[],
  productId: string,
  at: Date,
): CashbackPolicyCandidate | null {
  if (!Array.isArray(policies) || policies.length > 1000) throw new RangeError('At most 1000 policies may be evaluated');
  if (typeof productId !== 'string' || !productId || productId.length > 128) throw new RangeError('Invalid product ID');
  if (!(at instanceof Date) || !Number.isFinite(at.getTime())) throw new RangeError('Invalid evaluation date');
  const rank = { EXCLUSION: 3, PRODUCT: 2, GENERAL: 1 };
  const identities = new Set<string>();
  const matching: CashbackPolicyCandidate[] = [];
  for (const policy of policies) {
    validatePolicy(policy);
    const identity = JSON.stringify([policy.id, policy.version]);
    if (identities.has(identity)) throw new RangeError('Duplicate cashback policy identity');
    identities.add(identity);
    if (policy.active && (policy.startsAt === null || policy.startsAt <= at)
      && (policy.endsAt === null || at < policy.endsAt)
      && (policy.scope === 'GENERAL' || policy.productIds.length === 0 || policy.productIds.includes(productId))) matching.push(policy);
  }
  const compareText = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
  matching.sort((a, b) => rank[b.scope] - rank[a.scope]
    || b.priority - a.priority || compareText(a.id, b.id) || compareText(a.version, b.version));
  return matching[0] ?? null;
}

/** JSON-safe value snapshot. Future edits to a candidate cannot change an order. */
export function snapshotCashback(policy: CashbackPolicyCandidate | null, eligibleExternalMinor: bigint) {
  assertMinor(eligibleExternalMinor, 'eligibleExternalMinor');
  if (policy !== null) validatePolicy(policy);
  const rateBps = policy === null || policy.scope === 'EXCLUSION' ? 0 : policy.rateBps;
  return Object.freeze({
    currency: 'SAR' as const,
    policyId: policy?.id ?? null,
    policyVersion: policy?.version ?? null,
    scope: policy?.scope ?? null,
    rateBps,
    capMinor: policy?.capMinor?.toString() ?? null,
    eligibleExternalMinor: eligibleExternalMinor.toString(),
    awardMinor: cashbackAmount(eligibleExternalMinor, rateBps, policy?.capMinor).toString(),
  });
}
