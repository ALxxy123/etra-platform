import { describe, expect, it, vi } from "vitest";
import { SupportRequesterService } from "./support-requester.service";

describe("support requester profile", () => {
  it("uses the ticket owner and explicitly selects service data without account secrets", async () => {
    const prisma = {
      supportTicket: {
        findUnique: vi.fn().mockResolvedValue({ userId: "owner" }),
      },
      user: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ id: "owner", fullName: "سارة" }),
      },
    };
    const service = new SupportRequesterService(prisma as never);
    await service.profile("ticket");
    const input = prisma.user.findUnique.mock.calls[0]![0];
    expect(input.where).toEqual({ id: "owner" });
    expect(input.select.email).toBe(true);
    for (const key of [
      "passwordHash",
      "googleId",
      "sessionVersion",
      "refreshTokens",
      "emailOtps",
    ]) {
      expect(input.select[key]).toBeUndefined();
    }
  });
  it("rejects missing tickets before loading person data", async () => {
    const prisma = {
      supportTicket: { findUnique: vi.fn().mockResolvedValue(null) },
      user: { findUnique: vi.fn() },
    };
    await expect(
      new SupportRequesterService(prisma as never).profile("missing"),
    ).rejects.toThrow();
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });
  it("paginates payments and scopes both results and count to the ticket owner", async () => {
    const prisma = {
      supportTicket: {
        findUnique: vi.fn().mockResolvedValue({ userId: "owner" }),
      },
      payment: {
        findMany: vi.fn().mockResolvedValue([{ id: "payment" }]),
        count: vi.fn().mockResolvedValue(24),
      },
    };
    const result = await new SupportRequesterService(prisma as never).section(
      "ticket",
      "payments",
      { page: 2, pageSize: 10 },
    );
    expect(result).toMatchObject({
      total: 24,
      page: 2,
      pageSize: 10,
      totalPages: 3,
    });
    expect(prisma.payment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "owner" },
        skip: 10,
        take: 10,
      }),
    );
    expect(prisma.payment.count).toHaveBeenCalledWith({
      where: { userId: "owner" },
    });
    expect(
      prisma.payment.findMany.mock.calls[0]![0].select.metadata,
    ).toBeUndefined();
  });
  it("distinguishes removed courses, expired access and cancelled enrollment", async () => {
    const course = { id: "course", deletedAt: null };
    const common = {
      id: "e",
      status: "ACTIVE",
      deletedAt: null,
      expiresAt: null,
      course,
    };
    const prisma = {
      supportTicket: {
        findUnique: vi.fn().mockResolvedValue({ userId: "owner" }),
      },
      enrollment: {
        count: vi.fn().mockResolvedValue(4),
        findMany: vi.fn().mockResolvedValue([
          common,
          { ...common, expiresAt: new Date("2020-01-01") },
          { ...common, course: { ...course, deletedAt: new Date() } },
          {
            ...common,
            status: "CANCELLED",
            expiresAt: new Date("2020-01-01"),
          },
        ]),
      },
    };
    const result = await new SupportRequesterService(prisma as never).section(
      "t",
      "enrollments",
      { page: 1, pageSize: 10 },
    );
    expect(
      result.items.map((row) =>
        "accessState" in row ? [row.accessState, row.hasAccess] : null,
      ),
    ).toEqual([
      ["ACTIVE", true],
      ["EXPIRED", false],
      ["COURSE_REMOVED", false],
      ["CANCELLED", false],
    ]);
  });
  it("keeps the wallet currency on transaction records", async () => {
    const prisma = {
      supportTicket: {
        findUnique: vi.fn().mockResolvedValue({ userId: "owner" }),
      },
      walletTransaction: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            { id: "w", amount: 20, wallet: { currency: "USD" } },
          ]),
        count: vi.fn().mockResolvedValue(1),
      },
    };
    const result = await new SupportRequesterService(prisma as never).section(
      "t",
      "wallet",
      { page: 1, pageSize: 10 },
    );
    expect(result.items[0]).toMatchObject({ id: "w", currency: "USD" });
  });
});
