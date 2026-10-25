import { describe, expect, it, vi } from "vitest";
import { newAttempt } from "@etra/network-core";
import type { PrismaService } from "../../database/prisma/prisma.service";
import { NetworkLabsService } from "./network-labs.service";

function fixture() {
  const attempt = newAttempt(
    "30dfb4e4-e34a-4073-89a5-48ff770662d1",
    "owner",
    "shutdown",
  );
  const row: {
    id: string;
    userId: string;
    courseId: string | null;
    revision: number;
    payload: typeof attempt;
  } = {
    id: attempt.id,
    userId: "owner",
    courseId: null,
    revision: 0,
    payload: attempt,
  };
  const prisma = {
    enrollment: { findFirst: vi.fn().mockResolvedValue(null) },
    networkLabAttempt: {
      findFirst: vi
        .fn()
        .mockImplementation(({ where }) =>
          Promise.resolve(
            where.userId === "owner" ? structuredClone(row) : null,
          ),
        ),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn(),
    },
  };
  return {
    row,
    prisma,
    service: new NetworkLabsService(prisma as unknown as PrismaService),
  };
}
describe("Native LMS server boundary", () => {
  it("hides other students attempts and grades and never commits a forbidden mutation", async () => {
    const { service, prisma, row } = fixture();
    await expect(service.get("other", row.id)).rejects.toThrow(
      "المحاولة غير موجودة",
    );
    await expect(
      service.mutate("other", row.id, "submit", { revision: 0 }),
    ).rejects.toThrow("المحاولة غير موجودة");
    expect(prisma.networkLabAttempt.updateMany).not.toHaveBeenCalled();
  });
  it("checks course access on create, read and every mutation", async () => {
    const { service, row, prisma } = fixture();
    const courseId = "d93c13e9-8a49-4094-9629-54f1e1cd06fe";
    await expect(
      service.create("owner", { scenarioId: "vlan", courseId }),
    ).rejects.toThrow("لا يوجد تسجيل");
    row.courseId = courseId;
    await expect(
      service.mutate("owner", row.id, "command", {
        deviceId: "sw1",
        command: "enable",
        revision: 0,
      }),
    ).rejects.toThrow("لا يوجد تسجيل");
    expect(prisma.enrollment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          studentId: "owner",
          courseId,
          deletedAt: null,
          status: { in: ["ACTIVE", "COMPLETED"] },
        }),
      }),
    );
  });
  it("ignores no client grade: rejects unknown fields and uses atomic revision/status ownership checks", async () => {
    const { service, prisma, row } = fixture();
    await expect(
      service.mutate("owner", row.id, "submit", { revision: 0, score: 100 }),
    ).rejects.toThrow("حقول");
    const result = await service.mutate("owner", row.id, "submit", {
      revision: 0,
    });
    expect("evaluation" in result && result.evaluation?.passed).toBe(false);
    expect(prisma.networkLabAttempt.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: row.id, userId: "owner", revision: 0, status: "active" },
        data: expect.objectContaining({ status: "submitted", passed: false }),
      }),
    );
    prisma.networkLabAttempt.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.mutate("owner", row.id, "submit", { revision: 0 }),
    ).rejects.toThrow("تغيّرت");
  });
});
