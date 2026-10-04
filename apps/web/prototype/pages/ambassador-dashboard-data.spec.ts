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
const form = readFileSync(new URL("./AmbassadorApplicationForm.tsx", import.meta.url), "utf8");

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
    ])
      expect(center).toContain(path);
    expect(join).toContain("'/ambassador-program'");
  });

  it("applies through one shared form, validated by the server's own schemas", () => {
    expect(form).toContain("'/ambassador-program/applications'");
    expect(form).toContain("'/ambassadors/applications'");
    expect(form).toContain("publicAmbassadorApplicationSchema");
    expect(form).toContain("ambassadorApplicationSchema");
    expect(center).toContain("<AmbassadorApplicationForm");
    expect(join).toContain("<AmbassadorApplicationForm");
  });

  it("hides the form behind the admin-controlled registration gate", () => {
    expect(join).toContain("REGISTRATION_GATES.ambassador");
    expect(join).toContain("<ClosedNotice");
    expect(center).toContain("<ClosedNotice");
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

describe("ambassador overview helpers", () => {
  it("counts the days left in the Riyadh month", async () => {
    const { daysLeftInPeriod } = await import("./ambassadorModel");
    // نهاية أكتوبر بتوقيت الرياض = ٣١ أكتوبر ٢١:٠٠ UTC
    expect(daysLeftInPeriod("2026-10", new Date("2026-10-30T21:00:00Z"))).toBe(1);
    expect(daysLeftInPeriod("2026-10", new Date("2026-10-04T21:00:00Z"))).toBe(27);
    expect(daysLeftInPeriod("2026-10", new Date("2026-11-02T00:00:00Z"))).toBe(0);
  });

  it("builds six months oldest first, counting only active sales", async () => {
    const { monthlySeries } = await import("./ambassadorModel");
    const series = monthlySeries(
      [
        { period: "2026-09", status: "ACTIVE" },
        { period: "2026-09", status: "VOIDED" },
        { period: "2026-01", status: "ACTIVE" },
      ],
      "2026-10",
      7,
    );
    expect(series.map((s) => s.period)).toEqual([
      "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10",
    ]);
    expect(series.map((s) => s.sales)).toEqual([0, 0, 0, 0, 1, 7]);
    expect(monthlySeries([], "2026-02", 0, 3).map((s) => s.period)).toEqual(["2025-12", "2026-01", "2026-02"]);
  });

  it("guides a new ambassador until every first step is done", async () => {
    const { onboardingSteps } = await import("./ambassadorModel");
    const fresh = {
      code: "X", isActive: true, tiers: TIERS, minPayout: 100, refundWindowDays: 3,
      currentPeriod: { period: "2026-10", qualifiedSales: 0, tierAmount: 0, nextTier: null, settlesAt: "" },
      pendingPeriod: null,
      totals: { activeSales: 0, voidedSales: 0, legacyReferrals: 0 },
      balance: { earned: 0, paid: 0, inFlight: 0, available: 0 },
      bank: { accountName: null, bankName: null, iban: null, complete: false },
    };
    const steps = onboardingSteps(fresh);
    expect(steps.map((s) => s.done)).toEqual([false, false, false, false]);
    expect(steps[2]!.label).toContain("٥");
    const veteran = onboardingSteps({
      ...fresh,
      bank: { ...fresh.bank, complete: true },
      totals: { ...fresh.totals, activeSales: 9 },
      balance: { ...fresh.balance, earned: 75, paid: 75 },
    });
    expect(veteran.every((s) => s.done)).toBe(true);
  });

  it("share messages carry the link and promise no discount", async () => {
    const { shareMessages } = await import("./ambassadorModel");
    for (const m of shareMessages("https://etra.sa/?ref=ETRA1")) {
      expect(m.text).toContain("https://etra.sa/?ref=ETRA1");
      expect(m.text).not.toMatch(/خصم|مجاناً|كوبون/);
    }
  });
});
