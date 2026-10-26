import { describe, expect, it } from "vitest";
import { monthLabel, monthOptions, riyadhMonthKey } from "./mentorPayoutsShared";

describe("mentor payouts month helpers", () => {
  it("lists months from the first sale to the current one, newest first", () => {
    expect(monthOptions("2026-08", "2026-10")).toEqual(["2026-10", "2026-09", "2026-08"]);
  });

  it("crosses year boundaries", () => {
    expect(monthOptions("2025-11", "2026-02")).toEqual(["2026-02", "2026-01", "2025-12", "2025-11"]);
  });

  it("falls back to the current month when there are no sales or the first month is in the future", () => {
    expect(monthOptions(null, "2026-10")).toEqual(["2026-10"]);
    expect(monthOptions("2027-01", "2026-10")).toEqual(["2026-10"]);
  });

  it("uses the Riyadh month, so late evening UTC on the 31st is already next month", () => {
    expect(riyadhMonthKey(new Date("2026-09-30T21:30:00.000Z"))).toBe("2026-10");
    expect(riyadhMonthKey(new Date("2026-09-30T20:59:00.000Z"))).toBe("2026-09");
  });

  it("labels months with the Gregorian calendar", () => {
    // ar-SA الافتراضي هجري («ربيع الأول ١٤٤٨»)؛ المطلوب اسم الشهر الميلادي وسنة ٢٠٢٦.
    expect(monthLabel("2026-10")).toBe("أكتوبر ٢٠٢٦");
    expect(monthLabel("2026-01")).toBe("يناير ٢٠٢٦");
  });
});
