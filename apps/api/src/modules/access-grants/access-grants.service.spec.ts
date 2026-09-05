import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessGrantsService } from "./access-grants.service";
/* eslint-disable @typescript-eslint/no-explicit-any */
describe("Atomic access grants", () => {
  let prisma: any,
    roster: any,
    notifications: any,
    bootcamps: any,
    service: AccessGrantsService;
  const input = {
    studentId: "student",
    courseId: "course",
    reason: "Competition prize",
  };
  beforeEach(() => {
    prisma = {
      $queryRaw: vi.fn(),
      user: { findFirst: vi.fn().mockResolvedValue({ id: "student" }) },
      course: {
        findFirst: vi
          .fn()
          .mockResolvedValue({
            id: "course",
            title: "Camp",
            price: 330,
            mentorId: "mentor",
          }),
      },
      enrollment: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockResolvedValue({ id: "enrollment" }),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      accessGrant: {
        create: vi.fn(async ({ data }) => ({
          ...data,
          revokedAt: null,
          syncVersion: 0,
        })),
        findUnique: vi.fn().mockResolvedValue(null),
        update: vi.fn(),
        updateMany: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        aggregate: vi
          .fn()
          .mockResolvedValue({ _sum: { listPriceSnapshot: null } }),
      },
      $transaction: vi.fn(async (work) => work(prisma)),
    };
    roster = {
      addStudentToCourseSessions: vi.fn(),
      removeStudentFromCourseSessions: vi.fn(),
    };
    notifications = { create: vi.fn() };
    bootcamps = { noteOversellAtSettlement: vi.fn() };
    service = new AccessGrantsService(prisma, roster, bootcamps, notifications);
  });
  it("rejects self grants before mutations", async () => {
    await expect(service.grant(input, "student")).rejects.toThrow("لنفسك");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it("rejects existing active access", async () => {
    prisma.enrollment.findUnique.mockResolvedValue({
      status: "ACTIVE",
      deletedAt: null,
      expiresAt: null,
    });
    await expect(service.grant(input, "admin")).rejects.toThrow("بالفعل");
    expect(prisma.accessGrant.create).not.toHaveBeenCalled();
  });
  it("commits ownership and audit together before external effects", async () => {
    const grant = await service.grant(input, "admin");
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "Serializable",
    });
    expect(prisma.enrollment.upsert.mock.calls[0][0].create.activeGrantId).toBe(
      grant.id,
    );
    expect(grant.listPriceSnapshot).toBe(330);
    expect(grant.syncPending).toBe(true);
  });
  it("propagates failed persistence without running external effects", async () => {
    prisma.accessGrant.create.mockRejectedValue(new Error("Database failed"));
    await expect(service.grant(input, "admin")).rejects.toThrow(
      "Database failed",
    );
    expect(roster.addStudentToCourseSessions).not.toHaveBeenCalled();
    expect(roster.removeStudentFromCourseSessions).not.toHaveBeenCalled();
  });
  it("keeps synchronization pending when roster is unavailable", async () => {
    roster.removeStudentFromCourseSessions.mockRejectedValue(
      new Error("Roster failed"),
    );
    await expect(service.grant(input, "admin")).resolves.toMatchObject({
      syncPending: true,
    });
    expect(prisma.accessGrant.updateMany).not.toHaveBeenCalled();
  });
  it("revokes only access owned by the selected grant", async () => {
    const grant = {
      id: "old-grant",
      studentId: "student",
      courseId: "course",
      enrollmentId: "enrollment",
      revokedAt: null,
      syncVersion: 0,
    };
    prisma.accessGrant.findUnique.mockResolvedValue(grant);
    prisma.accessGrant.update.mockResolvedValue({
      ...grant,
      revokedAt: new Date(),
      syncVersion: 1,
    });
    prisma.enrollment.findUnique.mockResolvedValue({
      status: "ACTIVE",
      deletedAt: null,
      expiresAt: null,
      activeGrantId: null,
    });
    await service.revoke(grant.id, "admin");
    expect(
      prisma.enrollment.updateMany.mock.calls[0][0].where.activeGrantId,
    ).toBe("old-grant");
    expect(roster.removeStudentFromCourseSessions).not.toHaveBeenCalled();
    expect(
      prisma.accessGrant.updateMany.mock.calls[0][0].where.syncVersion,
    ).toBe(1);
  });
  it('leaves a retry when ownership changes during external synchronization', async () => {
    prisma.enrollment.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ status: 'ACTIVE', deletedAt: null, expiresAt: null, activeGrantId: null });
    await service.grant(input, 'admin');
    expect(prisma.accessGrant.updateMany).not.toHaveBeenCalled();
  });
  it("reports an empty ledger as zero", async () => {
    expect(await service.list()).toMatchObject({ total: 0, totalValue: 0 });
  });
});
