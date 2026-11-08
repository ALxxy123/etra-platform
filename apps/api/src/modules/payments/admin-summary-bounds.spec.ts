import { describe, expect, it } from "vitest";
import { riyadhPeriodStarts } from "./admin-summary-bounds";

describe("riyadhPeriodStarts", () => {
  it("يبدأ اليوم عند منتصف ليل الرياض لا منتصف ليل UTC", () => {
    // ٠١:٣٠ بتوقيت الرياض يوم ٨ نوفمبر = ٢٢:٣٠ UTC يوم ٧ نوفمبر.
    const bounds = riyadhPeriodStarts(new Date("2026-11-07T22:30:00Z"));
    expect(bounds.startOfToday.toISOString()).toBe("2026-11-07T21:00:00.000Z");
    expect(bounds.startOfMonth.toISOString()).toBe("2026-10-31T21:00:00.000Z");
    expect(bounds.startOfYear.toISOString()).toBe("2025-12-31T21:00:00.000Z");
  });

  it("ينقل الشهر والسنة عند منتصف ليل الرياض في رأس السنة", () => {
    // ٠٠:١٠ بتوقيت الرياض يوم ١ يناير ٢٠٢٧ وما زال ٣١ ديسمبر في UTC.
    const bounds = riyadhPeriodStarts(new Date("2026-12-31T21:10:00Z"));
    expect(bounds.startOfToday.toISOString()).toBe("2026-12-31T21:00:00.000Z");
    expect(bounds.startOfMonth.toISOString()).toBe("2026-12-31T21:00:00.000Z");
    expect(bounds.startOfYear.toISOString()).toBe("2026-12-31T21:00:00.000Z");
  });

  it("لا يتقدّم قبل منتصف ليل الرياض", () => {
    // ٢٣:٥٩ بتوقيت الرياض يوم ٨ نوفمبر.
    const bounds = riyadhPeriodStarts(new Date("2026-11-08T20:59:00Z"));
    expect(bounds.startOfToday.toISOString()).toBe("2026-11-07T21:00:00.000Z");
  });
});
