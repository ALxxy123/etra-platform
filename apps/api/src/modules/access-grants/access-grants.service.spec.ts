import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessGrantsService } from "./access-grants.service";
/* eslint-disable @typescript-eslint/no-explicit-any */
describe("Atomic access grants", () => {
  let prisma: any,
    roster: any,
    notifications: any,
    bootcamps: any,
    lifecycle: any,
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
        findUnique: vi.fn().mockResolvedValue({ isFree: false, price: 330, deletedAt: null }),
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
      payment: { findFirst: vi.fn().mockResolvedValue(null) },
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
      // F-03: grants serialise with settlement and refunds on the course-access lock.
      $executeRaw: vi.fn().mockResolvedValue(1),
    };
    roster = {
      addStudentToCourseSessions: vi.fn(),
      removeStudentFromCourseSessions: vi.fn(),
    };
    notifications = { create: vi.fn() };
    bootcamps = { noteOversellAtSettlement: vi.fn() };
    lifecycle = { enrollmentActivated: vi.fn().mockResolvedValue(undefined) };
    service = new AccessGrantsService(prisma, roster, bootcamps, notifications, lifecycle);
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
    expect(prisma.enrollment.upsert.mock.calls[0][0].create).toMatchObject({
      accessStartsAt: expect.any(Date),
      expiresAt: expect.any(Date),
      accessPolicyVersion: "bootcamp-two-calendar-months-v1",
    });
    expect(prisma.enrollment.upsert.mock.calls[0][0].update).not.toHaveProperty(
      "expiresAt",
    );
  });
  it("does not turn an expired enrollment into an administrative renewal", async () => {
    prisma.enrollment.findUnique.mockResolvedValue({
      status: "CANCELLED",
      expiresAt: new Date("2020-01-01"),
    });
    await expect(service.grant(input, "admin")).rejects.toThrow("انتهت مدة");
    expect(prisma.enrollment.upsert).not.toHaveBeenCalled();
  });
  it("gives a refunded legacy enrollment the current policy instead of unlimited access", async () => {
    prisma.enrollment.findUnique.mockResolvedValue({
      status: "CANCELLED",
      expiresAt: null,
      accessPolicyVersion: null,
    });
    await service.grant(input, "admin");
    expect(prisma.enrollment.upsert.mock.calls[0][0].update).toMatchObject({
      expiresAt: expect.any(Date),
      accessPolicyVersion: "bootcamp-two-calendar-months-v1",
    });
  });
  it("keeps the saved window of a revoked enrollment", async () => {
    prisma.enrollment.findUnique.mockResolvedValue({
      status: "CANCELLED",
      expiresAt: new Date(Date.now() + 86_400_000),
      accessPolicyVersion: "bootcamp-two-calendar-months-v1",
    });
    await service.grant(input, "admin");
    expect(prisma.enrollment.upsert.mock.calls[0][0].update).not.toHaveProperty(
      "expiresAt",
    );
  });
  it("rejects a live schedule longer than the access window before any write", async () => {
    prisma.course.findFirst.mockResolvedValue({
      id: "course",
      price: 330,
      mentorId: "mentor",
      deliveryMode: "LIVE",
      startsAt: new Date("2030-01-01T00:00:00Z"),
      endsAt: new Date("2030-06-01T00:00:00Z"),
    });
    await expect(service.grant(input, "admin")).rejects.toThrow("مدة الوصول");
    expect(prisma.enrollment.upsert).not.toHaveBeenCalled();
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
  it.each(['ACTIVE', 'CANCELLED'])(
    'grant revocation preserves independently paid access without changing %s status',
    async (status) => {
      const grant = {
        id: 'grant', studentId: 'student', courseId: 'course',
        enrollmentId: 'enrollment', revokedAt: null, syncVersion: 0,
      };
      prisma.accessGrant.findUnique.mockResolvedValue(grant);
      prisma.accessGrant.update.mockResolvedValue({ ...grant, revokedAt: new Date(), syncVersion: 1 });
      prisma.payment.findFirst.mockResolvedValue({ id: 'paid' });
      prisma.enrollment.findUnique.mockResolvedValue({
        status, deletedAt: null, expiresAt: null, activeGrantId: null,
      });

      await service.revoke(grant.id, 'admin');

      expect(prisma.enrollment.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'enrollment', studentId: 'student', courseId: 'course', activeGrantId: 'grant',
        },
        data: { activeGrantId: null },
      });
      expect(prisma.payment.findFirst).toHaveBeenCalledWith({
        where: { userId: 'student', courseId: 'course', type: 'ONE_TIME', status: 'PAID' },
        select: { id: true },
      });
    },
  );
  it('keeps access when the course became free before the grant was revoked', async () => {
    const grant = {
      id: 'grant', studentId: 'student', courseId: 'course',
      enrollmentId: 'enrollment', revokedAt: null, syncVersion: 0,
    };
    prisma.accessGrant.findUnique.mockResolvedValue(grant);
    prisma.accessGrant.update.mockResolvedValue({ ...grant, revokedAt: new Date(), syncVersion: 1 });
    prisma.course.findUnique.mockResolvedValue({ isFree: true, price: 0, deletedAt: null });

    await service.revoke(grant.id, 'admin');

    expect(prisma.enrollment.updateMany.mock.calls[0][0].data).toEqual({ activeGrantId: null });
  });
  it("reports an empty ledger as zero", async () => {
    expect(await service.list()).toMatchObject({ total: 0, totalValue: 0 });
  });
});
