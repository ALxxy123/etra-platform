import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { BootcampEnrollmentsService } from "./bootcamp-enrollments.service";
import { CoursesController } from "./courses.controller";
import { ROLES_KEY } from "../../common/decorators/roles.decorator";

function setup() {
  const row = {
    id: "e1",
    status: "ACTIVE",
    expiresAt: null,
    course: { deletedAt: null },
  };
  const prisma = {
    enrollment: {
      findMany: vi
        .fn<
          (args: {
            skip: number;
            take: number;
            where: unknown;
          }) => Promise<unknown[]>
        >()
        .mockResolvedValue([
          row,
          { ...row, id: "e2", status: "CANCELLED" },
          { ...row, id: "e3", expiresAt: new Date("2000-01-01") },
          { ...row, id: "e4", course: { deletedAt: new Date() } },
          { ...row, id: "e5", status: "COMPLETED" },
        ]),
      count: vi.fn().mockResolvedValue(55),
    },
    course: { findMany: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn((operations: Promise<unknown>[]) =>
      Promise.all(operations),
    ),
  };
  return { prisma, service: new BootcampEnrollmentsService(prisma as never) };
}

describe("admin bootcamp enrollment search", () => {
  it("searches name/email across all registrations and paginates in the database", async () => {
    const { service, prisma } = setup();
    const result = await service.list({
      q: "  سارة  ",
      courseId: "c1",
      page: "2",
    });
    const args = prisma.enrollment.findMany.mock.calls[0]![0];
    expect(args.skip).toBe(50);
    expect(args.take).toBe(50);
    expect(args.where).toMatchObject({
      deletedAt: null,
      courseId: "c1",
      student: {
        deletedAt: null,
        OR: [
          { fullName: { contains: "سارة", mode: "insensitive" } },
          { email: { contains: "سارة", mode: "insensitive" } },
        ],
      },
    });
    expect(prisma.enrollment.count).toHaveBeenCalledWith({ where: args.where });
    expect(result).toMatchObject({ total: 55, page: 2, pageSize: 50 });
    expect(result.items.map((item) => item.hasAccess)).toEqual([
      true,
      false,
      false,
      false,
      true,
    ]);
    expect(result.items[2]?.accessExpired).toBe(true);
  });

  it.each(["0", "-1", "1.5", "NaN", "1000001"])(
    "rejects invalid page %s",
    async (page) => {
      const { service, prisma } = setup();
      await expect(service.list({ page })).rejects.toThrow(
        "رقم الصفحة غير صالح",
      );
      expect(prisma.enrollment.findMany).not.toHaveBeenCalled();
    },
  );

  it("rejects oversized search and protects the endpoint with the admin role", async () => {
    await expect(
      setup().service.list({ q: "x".repeat(201) }),
    ).rejects.toThrow();
    expect(
      Reflect.getMetadata(
        ROLES_KEY,
        CoursesController.prototype.adminEnrollments,
      ),
    ).toEqual(["ADMIN"]);
  });
});
