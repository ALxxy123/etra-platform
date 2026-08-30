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
        { enrollments: { some: { mentorId: "mentor-1", deletedAt: null } } },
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
