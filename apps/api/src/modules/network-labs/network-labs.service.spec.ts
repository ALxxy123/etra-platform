import { describe, expect, it, vi } from "vitest";
import { ForbiddenException } from "@nestjs/common";
import { labTemplate, newAttempt } from "@etra/network-core";
import type { AuthUser } from "@etra/types";
import type { PrismaService } from "../../database/prisma/prisma.service";
import { NetworkLabsService } from "./network-labs.service";
import type { NetworkLabStudioService } from "./network-lab-studio.service";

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
  const guidance = { isAvailable: vi.fn().mockResolvedValue(true) };
  const guidanceAccess = { isVisible: vi.fn().mockResolvedValue(true) };
  return {
    row,
    prisma,
    guidance,
    guidanceAccess,
    service: new NetworkLabsService(
      prisma as unknown as PrismaService,
      undefined,
      guidance as never,
      guidanceAccess as never,
    ),
  };
}
describe("Free labs follow the private Guidance rollout", () => {
  it("rejects scenarios, create and reads for accounts that cannot see Guidance", async () => {
    const { service, guidanceAccess, prisma, row } = fixture();
    guidanceAccess.isVisible.mockResolvedValue(false);
    await expect(service.scenarios("owner")).rejects.toThrow("اللاب غير متاح");
    await expect(service.create("owner", { scenarioId: "shutdown" })).rejects.toThrow("اللاب غير متاح");
    await expect(service.get("owner", row.id)).rejects.toThrow("اللاب غير متاح");
    expect(prisma.networkLabAttempt.create).not.toHaveBeenCalled();
  });
  it("fails closed when the Guidance switch is off or its services are missing", async () => {
    const { service, guidance } = fixture();
    guidance.isAvailable.mockResolvedValue(false);
    await expect(service.scenarios("owner")).rejects.toThrow("اللاب غير متاح");
    const bare = new NetworkLabsService(fixture().prisma as unknown as PrismaService);
    await expect(bare.scenarios("owner")).rejects.toThrow("اللاب غير متاح");
  });
  it("hides free attempts from the list once Guidance is not visible", async () => {
    const { service, guidanceAccess, prisma, row } = fixture();
    (prisma.networkLabAttempt as Record<string, unknown>).findMany = vi.fn().mockResolvedValue([row]);
    expect(await service.list("owner")).toHaveLength(1);
    guidanceAccess.isVisible.mockResolvedValue(false);
    expect(await service.list("owner")).toHaveLength(0);
  });
});

describe("Staff network previews use current author rights independently of student grants", () => {
  function previewFixture(role: 'ADMIN' | 'MENTOR' = 'ADMIN') {
    const staff = { id: 'author', role } as AuthUser;
    const attempt = newAttempt('30dfb4e4-e34a-4073-89a5-48ff770662d1', staff.id, 'lab:draft', labTemplate('shutdown'));
    const row = { id: attempt.id, userId: staff.id, courseId: null, trackId: 'network-track', preview: true, revision: 0, payload: attempt };
    const prisma = {
      networkLabAttempt: {
        findFirst: vi.fn(({ where }) => Promise.resolve(where.userId === row.userId && where.preview === row.preview ? structuredClone(row) : null)),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const studio = { authorizeTrack: vi.fn().mockResolvedValue({ id: row.trackId }), studentAccess: vi.fn() };
    const guidance = { isAvailable: vi.fn().mockResolvedValue(true) };
    const guidanceAccess = { isVisible: vi.fn().mockResolvedValue(false) };
    const service = new NetworkLabsService(prisma as unknown as PrismaService, studio as unknown as NetworkLabStudioService, guidance as never, guidanceAccess as never);
    return { staff, row, prisma, studio, guidance, guidanceAccess, service };
  }

  for (const role of ['ADMIN', 'MENTOR'] as const) {
    it(`${role} can read, command, reset and submit their authorized draft preview without learner access`, async () => {
      const f = previewFixture(role);
      expect((await f.service.get(f.staff.id, f.row.id, f.staff)).id).toBe(f.row.id);
      const command = await f.service.mutate(f.staff.id, f.row.id, 'command', { deviceId: 'sw1', command: 'show interfaces status', revision: 0 }, f.staff);
      expect('result' in command && command.result.output).toContain('disabled');
      await f.service.mutate(f.staff.id, f.row.id, 'reset', { revision: 0 }, f.staff);
      await f.service.mutate(f.staff.id, f.row.id, 'submit', { revision: 0 }, f.staff);
      expect(f.studio.authorizeTrack).toHaveBeenCalledTimes(4);
      expect(f.guidanceAccess.isVisible).not.toHaveBeenCalled();
      expect(f.studio.studentAccess).not.toHaveBeenCalled();
    });
  }

  it('cannot read or mutate another owner preview, or consume a preview as a student attempt', async () => {
    const f = previewFixture();
    await expect(f.service.get('other', f.row.id, { id: 'other', role: 'ADMIN' } as AuthUser)).rejects.toThrow('المحاولة غير موجودة');
    await expect(f.service.mutate('other', f.row.id, 'reset', { revision: 0 }, { id: 'other', role: 'ADMIN' } as AuthUser)).rejects.toThrow('المحاولة غير موجودة');
    await expect(f.service.get(f.staff.id, f.row.id)).rejects.toThrow('المحاولة غير موجودة');
    await expect(f.service.get(f.staff.id, f.row.id, { id: 'other', role: 'ADMIN' } as AuthUser)).rejects.toThrow('المحاولة غير موجودة');
    expect(f.prisma.networkLabAttempt.updateMany).not.toHaveBeenCalled();
  });

  it('rechecks the global switch and exact track assignment before each preview mutation', async () => {
    const f = previewFixture('MENTOR');
    f.studio.authorizeTrack.mockRejectedValue(new ForbiddenException('Assignment revoked'));
    await expect(f.service.mutate(f.staff.id, f.row.id, 'command', { deviceId: 'sw1', command: 'enable', revision: 0 }, f.staff)).rejects.toThrow('Assignment revoked');
    f.studio.authorizeTrack.mockResolvedValue({ id: f.row.trackId });
    f.guidance.isAvailable.mockResolvedValue(false);
    await expect(f.service.mutate(f.staff.id, f.row.id, 'submit', { revision: 0 }, f.staff)).rejects.toThrow('إرشاد الشبكات غير متاح');
    expect(f.prisma.networkLabAttempt.updateMany).not.toHaveBeenCalled();
  });
});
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
