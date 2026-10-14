import { describe, expect, it, vi } from "vitest";
import { SupportService } from "./support.service";

describe("support administration", () => {
  it("combines search and filters and paginates without exposing unrelated users", async () => {
    const prisma = {
      supportTicket: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
      $transaction: vi.fn((queries: Promise<unknown>[]) =>
        Promise.all(queries),
      ),
    };
    await new SupportService(prisma as never, {} as never).listForAdmin({
      page: 2,
      pageSize: 20,
      search: "sara",
      category: "BILLING",
      priority: "HIGH",
      status: "OPEN",
    });
    const query = prisma.supportTicket.findMany.mock.calls[0]![0];
    expect(query).toMatchObject({
      where: { status: "OPEN", category: "BILLING", priority: "HIGH" },
      skip: 20,
      take: 20,
    });
    expect(query.where.OR).toHaveLength(3);
    expect(query.where.OR[2]).toEqual({
      user: { email: { contains: "sara", mode: "insensitive" } },
    });
    expect(prisma.supportTicket.count).toHaveBeenCalledWith({
      where: query.where,
    });
  });
  it("refuses assigning tickets to non-admin or inactive accounts", async () => {
    const prisma = {
      supportTicket: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ id: "t", userId: "u", status: "OPEN" }),
        update: vi.fn(),
      },
      user: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    await expect(
      new SupportService(prisma as never, {} as never).updateTicket("t", {
        assignedToId: "someone",
      }),
    ).rejects.toThrow(/فريق الدعم/);
    expect(prisma.supportTicket.update).not.toHaveBeenCalled();
    expect(prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "someone",
          role: "ADMIN",
          status: "ACTIVE",
          deletedAt: null,
        },
      }),
    );
  });
  it("reopens a closed ticket and clears its closed timestamp", async () => {
    const prisma = {
      supportTicket: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ id: "t", userId: "u", status: "CLOSED" }),
        update: vi.fn().mockResolvedValue({}),
      },
    };
    await new SupportService(prisma as never, {} as never).updateTicket("t", {
      status: "OPEN",
    });
    expect(prisma.supportTicket.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "OPEN", closedAt: null } }),
    );
  });
  it("keeps requester details out of the shared ticket response and prevents another person opening it", async () => {
    const prisma = {
      supportTicket: {
        findUnique: vi
          .fn()
          .mockResolvedValue({
            id: "t",
            userId: "owner",
            user: { email: "sara@example.com" },
          }),
      },
    };
    const service = new SupportService(prisma as never, {} as never);
    await expect(service.getTicket("t", "other", "STUDENT")).rejects.toThrow();
    expect(await service.getTicket("t", "owner", "STUDENT")).not.toHaveProperty(
      "requester",
    );
    expect(
      prisma.supportTicket.findUnique.mock.calls[0]![0].include.user.select,
    ).toEqual({ id: true, fullName: true, email: true });
  });
});
