import { describe, expect, it, vi } from "vitest";
import type { AuthUser } from "@etra/types";
import type { PrismaService } from "../../database/prisma/prisma.service";
import { NetworkLabStudioService } from "./network-lab-studio.service";
import {
  blueprintOf,
  initialState,
  type LabDefinition,
} from "@etra/network-core";
function authoredLab(): LabDefinition {
  const state = initialState("shutdown");
  return {
    title: "مختبر المرشد",
    description: "أعد تفعيل المنفذ المتوقف لاختبار السيناريو.",
    difficulty: "أساسي",
    minutes: 10,
    objectives: ["تفعيل المنفذ"],
    hints: [],
    devices: blueprintOf(state),
    links: state.links,
    goals: [
      {
        id: "up",
        kind: "portUp",
        label: "تفعيل المنفذ",
        deviceId: "sw1",
        port: "GigabitEthernet0/2",
        expected: true,
      },
    ],
    commands: [],
    solution: [
      "enable",
      "configure terminal",
      "interface gi0/2",
      "no shutdown",
    ].map((command) => ({ deviceId: "sw1", command })),
  };
}
const mentor = { id: "mentor", role: "MENTOR" } as AuthUser,
  admin = { id: "admin", role: "ADMIN" } as AuthUser;
function fixture(assigned = true) {
  const draft = authoredLab(),
    row = {
      id: "lab",
      trackId: "track",
      title: draft.title,
      revision: 1,
      version: 1,
      draft,
      published: draft,
    };
  const tx = {
    networkLabDefinition: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    networkLabAudit: { create: vi.fn().mockResolvedValue({}) },
  };
  const prisma = {
    guidanceTrack: {
      findFirst: vi.fn().mockResolvedValue({ id: "track", title: "شبكات" }),
    },
    networkLabAssignment: {
      findFirst: vi
        .fn()
        .mockResolvedValue(assigned ? { mentorId: "mentor" } : null),
    },
    networkLabDefinition: { findFirst: vi.fn().mockResolvedValue(row) },
    $transaction: vi.fn().mockImplementation((fn) => fn(tx)),
  };
  return {
    row,
    tx,
    prisma,
    service: new NetworkLabStudioService(prisma as unknown as PrismaService, { assertEnrollment: vi.fn().mockResolvedValue(undefined), assertTrack: vi.fn().mockResolvedValue(undefined) } as unknown as import('../guidance/core/guidance-access.service').GuidanceAccessService),
  };
}
describe("Network mentor authoring permissions", () => {
  it("requires assignment for every read/edit/publish/library operation", async () => {
    const { service, prisma } = fixture(false);
    await expect(service.get(mentor, "lab")).rejects.toThrow("المسند");
    await expect(service.save(mentor, "lab", 1, authoredLab())).rejects.toThrow(
      "المسند",
    );
    await expect(service.publish(mentor, "lab", 1)).rejects.toThrow("المسند");
    await expect(service.library(mentor, "track")).rejects.toThrow("المسند");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it("only admins assign and non-network/deleted tracks are not authorable", async () => {
    const { service, prisma } = fixture();
    await expect(service.assign(mentor, "track", "another")).rejects.toThrow();
    prisma.guidanceTrack.findFirst.mockResolvedValue(null);
    await expect(service.authorizeTrack(admin, "track")).rejects.toThrow(
      "غير موجود",
    );
  });
  it("publishes the validated solution with CAS and never changes historical attempts", async () => {
    const { service, tx, row } = fixture();
    await service.publish(mentor, "lab", 1);
    expect(tx.networkLabDefinition.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "lab", revision: 1, archived: false },
        data: expect.objectContaining({
          version: { increment: 1 },
          published: row.draft,
        }),
      }),
    );
    tx.networkLabDefinition.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.publish(mentor, "lab", 1)).rejects.toThrow("تغيّر");
  });
  it("refuses unsolvable drafts and strips no extra schema fields", async () => {
    const { service, row, prisma } = fixture();
    row.draft.solution = [];
    await expect(service.publish(mentor, "lab", 1)).rejects.toThrow(
      "حلًا مرجعيًا",
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(() => service.validate({ ...authoredLab(), score: 100 })).toThrow();
  });
});
