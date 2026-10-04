import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  payoutBlocker,
  periodLabel,
  salesCount,
  tierProgress,
  type AmbassadorDashboard,
} from "./ambassadorModel";

const center = readFileSync(new URL("./ambassadorCenter.tsx", import.meta.url), "utf8");
const join = readFileSync(new URL("./ambassadorJoin.tsx", import.meta.url), "utf8");

const TIERS = [
  { minSales: 5, amount: 75 },
  { minSales: 10, amount: 150 },
  { minSales: 20, amount: 300 },
  { minSales: 30, amount: 450 },
];

describe("ambassador dashboard data truth", () => {
  it("keeps failures distinct from real zero or empty data", () => {
    expect(center).not.toContain("useBackendData(");
    expect(center).toContain("useBackendResource");
    expect(center).toContain("DashboardResourceState");
  });

  it("reads every number from the real ambassador endpoints", () => {
    for (const path of [
      "/ambassadors/me",
      "/ambassadors/dashboard",
      "/ambassadors/sales",
      "/ambassadors/monthly-earnings",
      "/ambassadors/earnings",
      "/ambassadors/bank-details",
      "/ambassadors/payouts",
      "/ambassadors/applications",
    ])
      expect(center).toContain(path);
    expect(join).toContain("'/ambassador-program'");
  });

  it("never hard-codes a tier amount in the UI", () => {
    for (const amount of ["٧٥", "١٥٠", "٣٠٠", "٤٥٠", "75 ر", "450"]) {
      expect(center, amount).not.toContain(amount);
      expect(join, amount).not.toContain(amount);
    }
  });
});

describe("ambassador view model", () => {
  it("measures progress from the current tier floor", () => {
    expect(tierProgress(0, TIERS)).toBe(0);
    expect(tierProgress(3, TIERS)).toBe(60);
    expect(tierProgress(5, TIERS)).toBe(0);
    expect(tierProgress(7, TIERS)).toBe(40);
    expect(tierProgress(31, TIERS)).toBe(100);
  });

  it("explains exactly why a payout is unavailable", () => {
    const base: AmbassadorDashboard = {
      code: "ETRA000000",
      isActive: true,
      tiers: TIERS,
      minPayout: 100,
      refundWindowDays: 3,
      currentPeriod: { period: "2026-10", qualifiedSales: 0, tierAmount: 0, nextTier: null, settlesAt: "" },
      pendingPeriod: null,
      totals: { activeSales: 0, voidedSales: 0, legacyReferrals: 0 },
      balance: { earned: 150, paid: 0, inFlight: 0, available: 150 },
      bank: { accountName: "س", bankName: "ب", iban: "SA00 •••• 0000", complete: true },
    };
    expect(payoutBlocker(base)).toBeNull();
    expect(payoutBlocker({ ...base, bank: { ...base.bank, complete: false } })).toContain("البنكي");
    expect(payoutBlocker({ ...base, balance: { ...base.balance, available: 75 } })).toContain("١٠٠");
    expect(payoutBlocker({ ...base, balance: { ...base.balance, inFlight: 75 } })).toContain("قيد التحويل");
    expect(payoutBlocker({ ...base, isActive: false })).toContain("موقوف");
  });

  it("formats months and counts in Arabic", () => {
    expect(periodLabel("2026-10")).toContain("أكتوبر");
    expect(salesCount(1)).toBe("عملية واحدة");
    expect(salesCount(2)).toBe("عمليتان");
    expect(salesCount(5)).toBe("٥ عمليات");
    expect(salesCount(12)).toBe("١٢ عملية");
  });
});
