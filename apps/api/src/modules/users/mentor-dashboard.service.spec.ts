import { NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { UsersService } from "./users.service";

function build() {
  const prisma = {
    user: { findFirst: vi.fn() },
  };
  const service = new UsersService({} as never, prisma as never);
  return { prisma, service };
}

describe("UsersService.mentorStudentDetail", () => {
  it("returns only a student assigned to the current mentor", async () => {
    const { prisma, service } = build();
    prisma.user.findFirst.mockResolvedValue({
      id: "student-1",
      fullName: "سارة أحمد",
      email: "sara@example.com",
      status: "ACTIVE",
      lastLoginAt: null,
      enrollments: [],
      submissions: [],
      sessionParticipation: [],
    });

    await expect(
      service.mentorStudentDetail("mentor-1", "student-1"),
    ).resolves.toMatchObject({
      id: "student-1",
      fullName: "سارة أحمد",
      enrollments: [],
    });
    expect(prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "student-1", role: "STUDENT" }),
      }),
    );
    expect(prisma.user.findFirst.mock.calls[0]?.[0].where.OR).toEqual(
      expect.arrayContaining([
        {
          assignedMentors: { some: { mentorId: "mentor-1", deletedAt: null } },
        },
        {
          enrollments: {
            some: expect.objectContaining({
              mentorId: "mentor-1",
              deletedAt: null,
              status: { in: ["ACTIVE", "COMPLETED"] },
            }),
          },
        },
      ]),
    );
  });

  it("does not reveal an unrelated student", async () => {
    const { prisma, service } = build();
    prisma.user.findFirst.mockResolvedValue(null);

    await expect(
      service.mentorStudentDetail("mentor-1", "student-2"),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

/*
 * رُصد في الإنتاج (2026-09-10): «طلابي» كانت تعرض من سُحب وصوله أو استُردّ
 * مبلغه — أربعة من خمسة في معسكر واحد تسجيلاتهم ملغاة. الطالب الذي لم يعد
 * يملك الوصول ليس من طلاب المرشد، والمحادثة (`chat-access`) تحكم بهذا أصلاً.
 */
describe("UsersService.listStudentsForMentor", () => {
  function buildList() {
    const prisma = {
      mentorStudent: { findMany: vi.fn().mockResolvedValue([]) },
      enrollment: { findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
    };
    const service = new UsersService({} as never, prisma as never);
    return { prisma, service };
  }

  it("يستبعد التسجيلات الملغاة والمنتهية", async () => {
    const { prisma, service } = buildList();

    await service.listStudentsForMentor("mentor-1");

    expect(prisma.enrollment.findMany.mock.calls[0]?.[0].where).toMatchObject({
      mentorId: "mentor-1",
      deletedAt: null,
      status: { in: ["ACTIVE", "COMPLETED"] },
    });
  });
});
