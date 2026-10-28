import { it, describe, expect, vi } from "vitest";
import type { AuthUser } from "@etra/types";
import type { PrismaService } from "../../database/prisma/prisma.service";
import { LAB_TEMPLATES } from "@etra/guidance-labs";
import { GuidanceLabsService, artifactHash } from "./guidance-labs.service";
import type { GuidanceAccessService } from "../guidance/core/guidance-access.service";
const mentor = { id: "mentor", role: "MENTOR" } as AuthUser;
function fixture(assigned = true) {
  const definition = structuredClone(LAB_TEMPLATES[0]!.definition);
  const row = {
    id: "lab",
    trackId: "track",
    family: "AI",
    draft: definition,
    revision: 0,
    version: 0,
  };
  const tx = {
    guidanceLabDefinition: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    guidanceLabAudit: { create: vi.fn() },
  };
  const prisma = {
    guidanceTrack: {
      findFirst: vi.fn().mockResolvedValue({ id: "track", family: "AI" }),
    },
    guidanceLabAssignment: {
      findFirst: vi.fn().mockResolvedValue(assigned ? {} : null),
    },
    guidanceLabDefinition: { findFirst: vi.fn().mockResolvedValue(row) },
    guidanceEnrollment: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    guidanceMentorAssignment: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    user: { findMany: vi.fn().mockResolvedValue([]) },
    guidanceLabAttempt: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn().mockImplementation((f) =>
      f({
        ...prisma,
        ...tx,
        $queryRaw: vi.fn().mockResolvedValue([{ id: "student" }]),
      }),
    ),
  };
  return {
    prisma,
    tx,
    row,
    service: new GuidanceLabsService(prisma as unknown as PrismaService, { assertEnrollment: vi.fn().mockResolvedValue(undefined) } as unknown as GuidanceAccessService),
  };
}
describe("Guidance labs server ownership and grade boundaries", () => {
  it("copies public fixtures such as CSV into new attempts without copying private solutions", async () => {
    const { service, prisma, row } = fixture();
    const definition = structuredClone(
      LAB_TEMPLATES.find(
        (t) =>
          t.definition.runtime === "python" &&
          t.definition.starterFiles.some((f) => f.name === "sales.csv"),
      )!.definition,
    );
    definition.submission.extensions = ["py"];
    definition.solutionFiles = [
      { name: "private.py", content: "PRIVATE_REFERENCE" },
    ];
    vi.spyOn(service, "publicLab").mockResolvedValue({
      ...row,
      published: definition,
      version: 1,
    } as never);
    const enrollment = {
      id: "enrollment",
      userId: "student",
      trackId: "track",
      status: "ACTIVE",
      cancelledAt: null,
      startsAt: new Date(Date.now() - 86_400_000),
      endsAt: new Date(Date.now() + 86_400_000),
      entitlementSnapshot: [{ key: "labs.workspace_access", value: 1 }],
    };
    prisma.guidanceEnrollment.findMany.mockResolvedValue([enrollment] as never);
    prisma.guidanceEnrollment.findUnique.mockResolvedValue(enrollment as never);
    const create = vi
      .fn()
      .mockImplementation(({ data }) =>
        Promise.resolve({ ...data, id: "attempt" }),
      );
    Object.assign(prisma.guidanceLabAttempt, {
      count: vi.fn().mockResolvedValue(0),
      create,
    });
    const result = await service.createAttempt("student", "lab");
    expect(
      (result.payload as { files: { name: string }[] }).files.map(
        (f) => f.name,
      ),
    ).toEqual(["main.py", "sales.csv"]);
    expect(JSON.stringify(result)).not.toContain("PRIVATE_REFERENCE");
  });
  it("requires assignment before viewing, saving or publishing", async () => {
    const { service, prisma } = fixture(false);
    await expect(service.getLab(mentor, "lab")).rejects.toThrow("المسند");
    await expect(service.publish(mentor, "lab", 0, true)).rejects.toThrow(
      "المسند",
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it("does not expose student drafts or another owner", async () => {
    const { service, prisma } = fixture();
    await expect(service.getAttempt("other", "attempt")).rejects.toThrow(
      "غير موجودة",
    );
    expect(prisma.guidanceLabAttempt.findFirst).toHaveBeenCalledWith({
      where: { id: "attempt", userId: "other" },
    });
  });
  it("requires active enrollment and never grants access from a client role field", async () => {
    const { service } = fixture();
    await expect(service.studentAccess("student", "track")).rejects.toThrow(
      "اشتراك",
    );
    expect(() =>
      service.parsePayload({
        files: [],
        links: [],
        notes: "",
        role: "ADMIN",
        score: 100,
      }),
    ).toThrow();
  });
  it("publishes a snapshot with atomic revisions and rejects races", async () => {
    const { service, tx, row } = fixture();
    await service.publish(mentor, "lab", 0, true);
    expect(tx.guidanceLabDefinition.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "lab", revision: 0, archived: false },
        data: expect.objectContaining({
          published: service.parse(row.draft),
          version: { increment: 1 },
        }),
      }),
    );
    tx.guidanceLabDefinition.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.publish(mentor, "lab", 0, true)).rejects.toThrow(
      "تغيّر",
    );
  });
  it("content author assignment alone never grants access to another mentor's students", async () => {
    const { service, prisma } = fixture(true);
    prisma.guidanceLabAttempt.findFirst.mockResolvedValue({
      id: "attempt",
      enrollmentId: "enrollment",
      userId: "student",
      trackId: "track",
      status: "submitted",
    } as never);
    await expect(service.getReview(mentor, "attempt")).rejects.toThrow(
      "غير موجود",
    );
    await expect(service.review(mentor, "attempt", {})).rejects.toThrow(
      "غير موجود",
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it("the student's assigned guidance mentor can read a submitted snapshot without author access", async () => {
    const { service, prisma } = fixture(false);
    const a = {
      id: "attempt",
      enrollmentId: "enrollment",
      userId: "student",
      trackId: "track",
      status: "submitted",
      labVersion: 1,
      definition: LAB_TEMPLATES[0]!.definition,
      payload: { files: [], links: [], notes: "source" },
    };
    prisma.guidanceLabAttempt.findFirst.mockResolvedValue({
      ...a,
      artifactHash: artifactHash(a),
    } as never);
    prisma.guidanceMentorAssignment.findFirst.mockResolvedValue({
      id: "assignment",
    } as never);
    expect((await service.getReview(mentor, "attempt")).integrity).toBe(true);
    expect(prisma.guidanceMentorAssignment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          enrollmentId: "enrollment",
          status: "ACTIVE",
          enrollment: { userId: "student", trackId: "track" },
          mentor: expect.objectContaining({
            userId: mentor.id,
            status: "ACTIVE",
          }),
        }),
      }),
    );
  });
  it("review queues filter exact enrollment IDs, never all students in an authored track", async () => {
    const { service, prisma } = fixture(true);
    prisma.guidanceMentorAssignment.findMany.mockResolvedValue([
      { enrollmentId: "mine" },
    ] as never);
    await service.reviews(mentor, "track");
    expect(prisma.guidanceLabAttempt.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          trackId: "track",
          enrollmentId: { in: ["mine"] },
          status: { not: "draft" },
        }),
      }),
    );
  });
  it("legacy unbound submissions remain stored but cannot bypass the current enrollment scope", async () => {
    const { service, prisma } = fixture(true);
    const a = {
      id: "attempt",
      enrollmentId: null,
      userId: "student",
      trackId: "track",
      status: "reviewed",
      labVersion: 1,
      definition: LAB_TEMPLATES[0]!.definition,
      payload: { files: [], links: [], notes: "saved" },
    };
    prisma.guidanceLabAttempt.findFirst.mockResolvedValue(a as never);
    await expect(service.getReview(mentor, "attempt")).rejects.toThrow(
      "غير موجود",
    );
    await expect(service.getAttempt("student", "attempt")).rejects.toThrow("غير متاحة");
    expect(prisma.guidanceEnrollment.findMany).not.toHaveBeenCalled();
  });
  it("artifact fingerprints bind learner, version and content, not merely a notebook output", () => {
    const base = {
      userId: "u",
      labVersion: 1,
      definition: { title: "lab" },
      payload: { files: [{ name: "a.py", content: "print(1)" }], notes: "x" },
    };
    expect(artifactHash(base)).toBe(artifactHash(structuredClone(base)));
    expect(artifactHash(base)).toBe(
      artifactHash({
        ...base,
        payload: { notes: "x", files: [{ content: "print(1)", name: "a.py" }] },
      }),
    );
    expect(artifactHash(base)).not.toBe(
      artifactHash({ ...base, userId: "another" }),
    );
    expect(artifactHash(base)).not.toBe(
      artifactHash({ ...base, labVersion: 2 }),
    );
  });
});
