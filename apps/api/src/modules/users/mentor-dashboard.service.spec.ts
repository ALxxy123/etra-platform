import { NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { pendingForMentorWhere } from "../assignments/mentor-review-scope";
import { UsersService } from "./users.service";

function build() {
  const prisma = {
    user: { findFirst: vi.fn() },
    enrollment: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const service = new UsersService({} as never, prisma as never);
  return { prisma, service };
}

/** نداءات `findFirst`: الأول بوابة العلاقة، والثاني الملف نفسه بنطاقه. */
function detailSelect(prisma: ReturnType<typeof build>["prisma"]) {
  return prisma.user.findFirst.mock.calls[1]?.[0].select;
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
    // لا استعلام لنطاق ولا لملفّ بعد رفض البوابة.
    expect(prisma.enrollment.findMany).not.toHaveBeenCalled();
    expect(prisma.user.findFirst).toHaveBeenCalledTimes(1);
  });
});

/*
 * سيناريو المراجعة: تسجيلٌ نشط واحد مع المرشد كان يفتح الملف كاملاً —
 * كل تسجيلات الطالب وكل تسليماته بدرجاتها وتعليقاتها، ومنها ما يخصّ مرشدين
 * آخرين في دورات أخرى.
 */
describe("UsersService.mentorStudentDetail — نطاق الإرشاد", () => {
  it("مرشد الدورة يرى تسجيلات دوراته وتسليماتها وحدها", async () => {
    const { prisma, service } = build();
    prisma.user.findFirst
      .mockResolvedValueOnce({ id: "student-1", assignedMentors: [] })
      .mockResolvedValueOnce({ id: "student-1" });
    prisma.enrollment.findMany.mockResolvedValue([{ courseId: "course-a" }]);

    await service.mentorStudentDetail("mentor-1", "student-1");

    expect(prisma.enrollment.findMany.mock.calls[0]?.[0].where).toEqual({
      studentId: "student-1",
      deletedAt: null,
      OR: [{ mentorId: "mentor-1" }, { course: { mentorId: "mentor-1" } }],
    });
    const select = detailSelect(prisma);
    expect(select.enrollments.where).toEqual({
      deletedAt: null,
      courseId: { in: ["course-a"] },
    });
    expect(select.submissions.where).toEqual({
      assignment: { courseId: { in: ["course-a"] } },
    });
    // الجلسات: ما قدّمه هذا المرشد وحده.
    expect(select.sessionParticipation.where).toEqual({
      session: { mentorId: "mentor-1", deletedAt: null },
    });
  });

  it("الإسناد المباشر إرشادٌ شامل: الملف كاملاً بلا حصر بالدورات", async () => {
    const { prisma, service } = build();
    prisma.user.findFirst
      .mockResolvedValueOnce({
        id: "student-1",
        assignedMentors: [{ mentorId: "mentor-1" }],
      })
      .mockResolvedValueOnce({ id: "student-1" });

    await service.mentorStudentDetail("mentor-1", "student-1");

    expect(prisma.enrollment.findMany).not.toHaveBeenCalled();
    const select = detailSelect(prisma);
    expect(select.enrollments.where).toEqual({ deletedAt: null });
    expect(select.submissions.where).toEqual({});
  });

  it("لا دورات في النطاق ⇒ لا تسليمات، لا كلّها", async () => {
    const { prisma, service } = build();
    prisma.user.findFirst
      .mockResolvedValueOnce({ id: "student-1", assignedMentors: [] })
      .mockResolvedValueOnce({ id: "student-1" });

    await service.mentorStudentDetail("mentor-1", "student-1");

    expect(detailSelect(prisma).submissions.where).toEqual({
      assignment: { courseId: { in: [] } },
    });
  });
});

describe("UsersService.mentorDashboard", () => {
  function dashboard(assigned = true, authorsTrack = true) {
    const count = vi.fn().mockResolvedValue(4);
    const prisma = {
      guidanceLabAssignment: {
        findMany: vi.fn().mockResolvedValue(authorsTrack ? [{ trackId: "lab-track" }] : []),
      },
      guidanceTrack: {
        findMany: vi.fn().mockResolvedValue(authorsTrack ? [{ id: "lab-track" }] : []),
      },
      guidanceMentorAssignment: {
        findMany: vi.fn().mockResolvedValue(assigned ? [
          { enrollmentId: "assigned-enrollment", enrollment: { trackId: "student-track" } },
        ] : []),
      },
      guidanceLabAttempt: { count: vi.fn().mockResolvedValue(assigned ? 3 : 0) },
      mentorStudent: { findMany: vi.fn().mockResolvedValue([]) },
      enrollment: { findMany: vi.fn().mockResolvedValue([]) },
      assignmentSubmission: { count },
      $transaction: vi.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
    };
    const service = new UsersService({} as never, prisma as never);
    return { prisma, count, service };
  }

  it("counts lab submissions only for currently assigned learners", async () => {
    const { prisma, count, service } = dashboard();
    const result = await service.mentorDashboard("mentor-1");

    expect(result.pendingSubmissions).toBe(4);
    expect(result.pendingLabSubmissions).toBe(3);
    expect(prisma.guidanceMentorAssignment.findMany).toHaveBeenCalledWith({
      where: {
        status: "ACTIVE",
        mentor: {
          userId: "mentor-1",
          status: "ACTIVE",
          user: { status: "ACTIVE", deletedAt: null },
        },
      },
      select: { enrollmentId: true, enrollment: { select: { trackId: true } } },
    });
    expect(prisma.guidanceLabAttempt.count).toHaveBeenCalledWith({
      where: { enrollmentId: { in: ["assigned-enrollment"] }, status: "submitted" },
    });
    // العدّاد يبني شرطه من النطاق الموحّد نفسه الذي يبني مركز التسليمات.
    expect(count.mock.calls[0]?.[0].where).toEqual(
      pendingForMentorWhere({ supervised: [], delegated: [] }),
    );
    // والنطاق يشترط تسجيلاً نشطاً وإسناداً شاملاً لم يُنهَ.
    expect(JSON.stringify(prisma.enrollment.findMany.mock.calls[0]?.[0].where)).toContain('"deletedAt":null');
    expect(prisma.mentorStudent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { mentorId: "mentor-1", deletedAt: null } }),
    );
  });

  it("does not count all submissions just because the mentor authors their track", async () => {
    const { prisma, service } = dashboard(false, true);
    const result = await service.mentorDashboard("mentor-1");
    expect(result.pendingLabSubmissions).toBe(0);
    expect(prisma.guidanceLabAttempt.count).toHaveBeenCalledWith({
      where: { enrollmentId: { in: [] }, status: "submitted" },
    });
  });

  it("keeps the review link available to assigned mentors without author rights", async () => {
    const { service } = dashboard(true, false);
    const result = await service.mentorDashboard("mentor-1");
    expect(result.labTrackCount).toBe(1);
    expect(result.pendingLabSubmissions).toBe(3);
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
      $transaction: vi.fn((queries: Promise<unknown>[]) =>
        Promise.all(queries),
      ),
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
