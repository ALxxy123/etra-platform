import { describe, expect, it, vi } from "vitest";
import { PricingService } from "./pricing.service";
import { PrismaService } from "../../database/prisma/prisma.service";
import { SettingsService } from "./settings.service";

describe("student discount expiry at checkout", () => {
  it("reads fresh eligibility and removes the discount at expiry without a cron or new session", async () => {
    const end = new Date("2027-09-07T12:00:00Z");
    const findFirst = vi
      .fn()
      .mockResolvedValue({
        studentVerifiedAt: new Date("2026-09-07T12:00:00Z"),
        studentVerifiedUntil: end,
      });
    const get = vi.fn().mockResolvedValue(20);
    const service = new PricingService(
      { user: { findFirst } } as unknown as PrismaService,
      { get } as unknown as SettingsService,
    );
    expect(
      await service.studentDiscountPct("student", new Date(end.getTime() - 1)),
    ).toBe(20);
    expect(await service.studentDiscountPct("student", end)).toBe(0);
    expect(
      await service.studentDiscountPct("student", new Date(end.getTime() + 1)),
    ).toBe(0);
    findFirst.mockResolvedValue(null);
    expect(
      await service.studentDiscountPct("student", new Date(end.getTime() - 1)),
    ).toBe(0);
    expect(findFirst).toHaveBeenCalledTimes(4);
    expect(get).toHaveBeenCalledTimes(1);
  });
});
