import { describe, expect, it } from 'vitest';
import {
  MAX_WALLET_MINOR,
  cashbackAmount,
  cumulativeCashbackReversal,
  cumulativeRefundAllocation,
  decimalSarToMinor,
  mentorShareDrift,
  mentorShareOnCash,
  minorToDecimalSar,
  parseMinor,
  refundIncrement,
  selectCashbackPolicy,
  snapshotCashback,
  splitFunding,
  type CashbackPolicyCandidate,
} from './wallet-funding';

describe('exact wallet money', () => {
  it('round trips values beyond Number precision and the storage boundary', () => {
    expect(parseMinor('9223372036854775807')).toBe(MAX_WALLET_MINOR);
    expect(decimalSarToMinor('92233720368547758.07')).toBe(MAX_WALLET_MINOR);
    expect(minorToDecimalSar(MAX_WALLET_MINOR)).toBe('92233720368547758.07');
    expect(decimalSarToMinor('0.1')).toBe(10n);
    expect(decimalSarToMinor('85')).toBe(8500n);
    expect(minorToDecimalSar(1n)).toBe('0.01');
    expect(parseMinor('0', true)).toBe(0n);
  });

  it.each(['-1', '+1', '01', '1.00', '1e3', ' 1', '', '١', '9223372036854775808', '9'.repeat(10000)])('rejects invalid integer input %s', (input) => {
    expect(() => parseMinor(input)).toThrow(RangeError);
  });

  it.each(['-0.01', '00.50', '1.001', '1e3', '.50', '1.', 'Infinity', '92233720368547758.08'])('rejects invalid decimals without silently rounding %s', (input) => {
    expect(() => decimalSarToMinor(input)).toThrow(RangeError);
  });

  it('rejects zero writes, negatives, non-bigint amounts and invalid bps', () => {
    expect(() => parseMinor('0')).toThrow();
    expect(() => parseMinor(1 as unknown as string)).toThrow();
    expect(() => minorToDecimalSar(-1n)).toThrow();
    expect(() => splitFunding(10n, -1n, true)).toThrow();
    expect(() => cashbackAmount(-1n, 500)).toThrow();
    for (const bps of [-1, 10001, 0.5, NaN, Infinity]) expect(() => cashbackAmount(100n, bps)).toThrow();
    expect(() => cashbackAmount(100n, 500, -1n)).toThrow();
    expect(() => splitFunding(1 as unknown as bigint, 0n, true)).toThrow();
  });

  it('funds from available money only when requested, preserving the order total', () => {
    expect(splitFunding(8500n, 10000n, true)).toEqual({ walletMinor: 8500n, externalMinor: 0n });
    expect(splitFunding(8500n, 3000n, true)).toEqual({ walletMinor: 3000n, externalMinor: 5500n });
    expect(splitFunding(8500n, 3000n, false)).toEqual({ walletMinor: 0n, externalMinor: 8500n });
    expect(splitFunding(0n, 3000n, true)).toEqual({ walletMinor: 0n, externalMinor: 0n });
    expect(cashbackAmount(5500n, 500)).toBe(275n);
    expect(cashbackAmount(0n, 500)).toBe(0n);
    expect(cashbackAmount(199n, 500)).toBe(9n);
    expect(cashbackAmount(MAX_WALLET_MINOR, 10000)).toBe(MAX_WALLET_MINOR);
  });
});

describe('cumulative cashback reversal', () => {
  it('retains the original cap and reverses only when remaining entitlement decreases', () => {
    expect(cashbackAmount(10000n, 1000, 500n)).toBe(500n);
    expect(cumulativeCashbackReversal(10000n, 4000n, 1000, 500n)).toBe(0n);
    expect(cumulativeCashbackReversal(10000n, 6000n, 1000, 500n)).toBe(100n);
    expect(cumulativeCashbackReversal(10000n, 10000n, 1000, 500n)).toBe(500n);
  });

  it('avoids losing rounded pennies across repeated partial refunds', () => {
    expect(cashbackAmount(199n, 500)).toBe(9n);
    const first = cumulativeCashbackReversal(199n, 1n, 500);
    const second = cumulativeCashbackReversal(199n, 20n, 500);
    const final = cumulativeCashbackReversal(199n, 199n, 500);
    expect([first, second, final]).toEqual([0n, 1n, 9n]);
    expect(first + (second - first) + (final - second)).toBe(9n);
    expect(() => cumulativeCashbackReversal(199n, 200n, 500)).toThrow();
  });
});

describe('cumulative refund funding', () => {
  it('allocates repeated partial refunds without refunding a funding source twice', () => {
    const first = refundIncrement(3000n, 5500n, 0n, 2833n);
    const second = refundIncrement(3000n, 5500n, 2833n, 5666n);
    const final = refundIncrement(3000n, 5500n, 5666n, 8500n);
    expect(first.walletMinor + first.externalMinor).toBe(2833n);
    expect(second.walletMinor + second.externalMinor).toBe(2833n);
    expect(final.walletMinor + final.externalMinor).toBe(2834n);
    expect(first.walletMinor + second.walletMinor + final.walletMinor).toBe(3000n);
    expect(first.externalMinor + second.externalMinor + final.externalMinor).toBe(5500n);
    expect(refundIncrement(3000n, 5500n, 5666n, 5666n)).toEqual({ walletMinor: 0n, externalMinor: 0n });
  });

  it('assigns an indivisible penny to larger remaining funding, wallet on equal remaining', () => {
    expect(cumulativeRefundAllocation(1n, 2n, 1n)).toEqual({ walletMinor: 0n, externalMinor: 1n });
    expect(cumulativeRefundAllocation(1n, 1n, 1n)).toEqual({ walletMinor: 1n, externalMinor: 0n });
    expect(cumulativeRefundAllocation(2n, 1n, 2n)).toEqual({ walletMinor: 2n, externalMinor: 0n });
    expect(cumulativeRefundAllocation(1n, 2n, 2n)).toEqual({ walletMinor: 1n, externalMinor: 1n });
  });

  it('conserves every penny and has monotone capped targets for all small two-source splits', () => {
    for (let wallet = 0n; wallet <= 20n; wallet++) {
      for (let external = 0n; external <= 20n; external++) {
        let prior = { walletMinor: 0n, externalMinor: 0n };
        for (let refunded = 0n; refunded <= wallet + external; refunded++) {
          const next = cumulativeRefundAllocation(wallet, external, refunded);
          expect(next.walletMinor + next.externalMinor).toBe(refunded);
          expect(next.walletMinor >= prior.walletMinor && next.walletMinor <= wallet).toBe(true);
          expect(next.externalMinor >= prior.externalMinor && next.externalMinor <= external).toBe(true);
          prior = next;
        }
        expect(prior).toEqual({ walletMinor: wallet, externalMinor: external });
      }
    }
  });

  it('supports large exact amounts, zero funding and rejects invalid cumulative history', () => {
    expect(cumulativeRefundAllocation(MAX_WALLET_MINOR - 1n, 1n, MAX_WALLET_MINOR)).toEqual({ walletMinor: MAX_WALLET_MINOR - 1n, externalMinor: 1n });
    expect(cumulativeRefundAllocation(0n, 0n, 0n)).toEqual({ walletMinor: 0n, externalMinor: 0n });
    expect(() => cumulativeRefundAllocation(10n, 20n, 31n)).toThrow();
    expect(() => cumulativeRefundAllocation(MAX_WALLET_MINOR, 1n, 0n)).toThrow();
    expect(() => refundIncrement(10n, 20n, 20n, 19n)).toThrow();
  });
});

function policy(overrides: Partial<CashbackPolicyCandidate> = {}): CashbackPolicyCandidate {
  return { id: 'general', version: 'v1', scope: 'GENERAL', productIds: [], priority: 0,
    active: true, startsAt: null, endsAt: null, rateBps: 500, ...overrides };
}

describe('cashback policy selection and snapshots', () => {
  const at = new Date('2026-10-25T09:00:00Z');
  it('exclusion overrides product overrides general regardless of priority or rate', () => {
    const general = policy({ priority: 100 });
    const product = policy({ id: 'product', scope: 'PRODUCT', productIds: ['course'], rateBps: 300 });
    const exclusion = policy({ id: 'excluded', scope: 'EXCLUSION', productIds: ['course'], priority: -100 });
    expect(selectCashbackPolicy([general, product], 'course', at)?.id).toBe('product');
    expect(selectCashbackPolicy([general, product, exclusion], 'course', at)?.id).toBe('excluded');
    expect(selectCashbackPolicy([general, product, exclusion], 'other', at)?.id).toBe('general');
    expect(snapshotCashback(exclusion, 10000n).awardMinor).toBe('0');
  });

  it('uses explicit priority and stable IDs independent of input order, without stacking', () => {
    const a = policy({ id: 'a', rateBps: 100 });
    const b = policy({ id: 'b', rateBps: 900 });
    expect(selectCashbackPolicy([b, a], 'course', at)?.id).toBe('a');
    expect(selectCashbackPolicy([a, b], 'course', at)?.id).toBe('a');
    expect(selectCashbackPolicy([a, { ...b, priority: 1 }], 'course', at)?.id).toBe('b');
    expect(snapshotCashback(selectCashbackPolicy([a, b], 'course', at), 10000n).awardMinor).toBe('100');
  });

  it('uses inclusive starts, exclusive ends and rejects inactive or future policies', () => {
    expect(selectCashbackPolicy([policy({ startsAt: at })], 'course', at)?.id).toBe('general');
    expect(selectCashbackPolicy([policy({ endsAt: at })], 'course', at)).toBeNull();
    expect(selectCashbackPolicy([policy({ startsAt: new Date(at.getTime() + 1) })], 'course', at)).toBeNull();
    expect(selectCashbackPolicy([policy({ active: false })], 'course', at)).toBeNull();
    expect(() => selectCashbackPolicy([policy({ endsAt: new Date('invalid') })], 'course', at)).toThrow();
    expect(() => selectCashbackPolicy([policy(), policy()], 'course', at)).toThrow();
    expect(() => selectCashbackPolicy([policy({ scope: 'PRODUCT' })], 'course', at)).toThrow();
  });

  it('produces immutable JSON-safe snapshots detached from later policy edits', () => {
    const selected = policy({ capMinor: 250n });
    const snapshot = snapshotCashback(selected, 10000n);
    selected.rateBps = 1000;
    selected.capMinor = 500n;
    expect(snapshot).toMatchObject({ currency: 'SAR', rateBps: 500, capMinor: '250', awardMinor: '250' });
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(() => JSON.stringify(snapshot)).not.toThrow();
    expect(snapshotCashback(null, 10000n)).toMatchObject({ policyId: null, rateBps: 0, awardMinor: '0' });
  });
});

describe('mentorShareOnCash — حصة المرشد على النقد المدفوع لا على رصيد المحفظة', () => {
  it('الحالة الفعلية: ١١٫٥٦ بطاقة بنسبة ٤٠٪ = ٤٫٦٢', () => {
    expect(mentorShareOnCash(1156n, 40)).toBe(4.62);
  });

  it('الدفع كله من المحفظة: لا حصة للمرشد', () => {
    expect(mentorShareOnCash(0n, 40)).toBe(0);
  });

  it('الدفع كله بالبطاقة: نفس الحساب السابق على كامل المبلغ', () => {
    expect(mentorShareOnCash(3999n, 40)).toBe(16);
    expect(mentorShareOnCash(40000n, 40)).toBe(160);
  });

  it('النسبة الكسرية تُقرَّب لأقرب هللة', () => {
    expect(mentorShareOnCash(1000n, 37.5)).toBe(3.75);
    expect(mentorShareOnCash(333n, 50)).toBe(1.67);
  });

  it('بلا مرشد تبقى null', () => {
    expect(mentorShareOnCash(1156n, null)).toBeNull();
  });
});

describe('mentorShareOnCash — ضمان القسمة', () => {
  it('الحصة لا تتجاوز المدفوع، والمرشد + المنصة = المدفوع بالهللة', () => {
    for (const pct of [0, 12.5, 33.33, 40, 50, 70, 100]) {
      for (let minor = 0n; minor <= 20_000n; minor += 37n) {
        const share = mentorShareOnCash(minor, pct)!;
        const shareMinor = BigInt(Math.round(share * 100));
        expect(shareMinor).toBeGreaterThanOrEqual(0n);
        expect(shareMinor).toBeLessThanOrEqual(minor);
        expect(shareMinor + (minor - shareMinor)).toBe(minor);
      }
    }
  });

  it('يرفض نسبة خارج ٠–١٠٠ بدل أن يقسم أكثر من المدفوع', () => {
    expect(() => mentorShareOnCash(1000n, 120)).toThrow(RangeError);
    expect(() => mentorShareOnCash(1000n, -1)).toThrow(RangeError);
    expect(() => mentorShareOnCash(1000n, Number.NaN)).toThrow(RangeError);
  });
});

describe('mentorShareDrift — كشف حصص المحفظة القديمة', () => {
  it('الحالة الفعلية: محفوظ ١٦٫٠٠ والصحيح ٤٫٦٢ ⇒ زيادة ١١٫٣٨', () => {
    expect(mentorShareDrift({ storedShare: '16', sharePct: '40', externalMinor: 1156n }))
      .toEqual({ storedMinor: 1600n, expectedMinor: 462n, overpaidMinor: 1138n });
  });

  it('الحصة المصحَّحة أو الجديدة لا فرق فيها', () => {
    expect(mentorShareDrift({ storedShare: '4.62', sharePct: '40', externalMinor: 1156n })).toBeNull();
  });

  it('المحفظة الكاملة: كل الحصة المحفوظة زيادة', () => {
    expect(mentorShareDrift({ storedShare: '16.00', sharePct: '40.00', externalMinor: 0n }))
      .toEqual({ storedMinor: 1600n, expectedMinor: 0n, overpaidMinor: 1600n });
  });

  it('بلا مرشد أو بلا لقطة نسبة: لا يُحكم', () => {
    expect(mentorShareDrift({ storedShare: null, sharePct: '40', externalMinor: 1156n })).toBeNull();
    expect(mentorShareDrift({ storedShare: '16', sharePct: null, externalMinor: 1156n })).toBeNull();
  });
});
