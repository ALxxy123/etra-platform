import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, it, expect, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { LAB_TEMPLATES } from "@etra/guidance-labs";
import { GuidanceLabsService } from "../src/modules/guidance-labs/guidance-labs.service";
import type { PrismaService } from "../src/database/prisma/prisma.service";
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
  TEST_DATABASE_URL,
} from "./e2e-setup";

// This suite tests actual SQL row locks and transactions, not mocked Prisma.
// Entitlement is deliberately stubbed here; the native HTTP QA covers that guard.
(hasTestDatabase ? describe : describe.skip)(
  "guidance lab PostgreSQL reliability",
  () => {
    let app: INestApplication,
      prisma: PrismaService,
      labs: GuidanceLabsService,
      trackId: string,
      mentorId: string;
    let n = 0;
    const definition = LAB_TEMPLATES.find((t) =>
      t.definition.title.startsWith("JavaScript ·"),
    )!.definition;
    const json = (v: unknown) =>
      JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
    const learner = async () =>
      prisma.user.create({
        data: {
          email: `lab-reliability-${++n}@etra.test`,
          fullName: "طالب اختبار SQL",
          role: "STUDENT",
          status: "ACTIVE",
        },
      });
    const published = async () =>
      prisma.guidanceLabDefinition.create({
        data: {
          trackId,
          createdById: mentorId,
          title: `موثوقية ${++n}`,
          family: "PROGRAMMING",
          kind: "code",
          draft: json(definition),
          published: json(definition),
          publishedAt: new Date(),
          version: 1,
        },
      });
    beforeAll(async () => {
      // Never point a schema-resetting test at a normal development/production DB.
      if (!/\/etra_test(?:\?|$)/.test(TEST_DATABASE_URL!))
        throw Error(
          "This suite requires a dedicated database named etra_test.",
        );
      applyTestEnv();
      resetTestSchema();
      ({ app, prisma } = await createTestApp());
      labs = app.get(GuidanceLabsService);
      vi.spyOn(labs, "studentAccess").mockResolvedValue(undefined);
      mentorId = (
        await prisma.user.create({
          data: {
            email: "lab-reviewer-sql@etra.test",
            fullName: "مرشد اختبار SQL",
            role: "MENTOR",
            status: "ACTIVE",
          },
        })
      ).id;
      trackId = (
        await prisma.guidanceTrack.create({
          data: {
            slug: "lab-reliability",
            title: "مسار موثوقية",
            family: "PROGRAMMING",
          },
        })
      ).id;
      await prisma.guidanceLabAssignment.create({
        data: { trackId, mentorId, assignedById: mentorId },
      });
    });
    afterAll(async () => {
      vi.restoreAllMocks();
      await app?.close();
    });
    it("parallel clicks resume one draft instead of making duplicates", async () => {
      const u = await learner(),
        l = await published();
      const result = await Promise.all(
        Array.from({ length: 6 }, () => labs.createAttempt(u.id, l.id)),
      );
      expect(new Set(result.map((a) => a.id)).size).toBe(1);
      expect(
        await prisma.guidanceLabAttempt.count({ where: { userId: u.id } }),
      ).toBe(1);
    });
    it("parallel creation cannot exceed the 20-active-draft limit", async () => {
      const u = await learner();
      for (let i = 0; i < 19; i++) {
        const l = await published();
        await labs.createAttempt(u.id, l.id);
      }
      const [a, b] = await Promise.all([published(), published()]);
      const result = await Promise.allSettled([
        labs.createAttempt(u.id, a.id),
        labs.createAttempt(u.id, b.id),
      ]);
      expect(result.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(result.filter((r) => r.status === "rejected")).toHaveLength(1);
      expect(
        await prisma.guidanceLabAttempt.count({
          where: { userId: u.id, status: "draft", archivedAt: null },
        }),
      ).toBe(20);
    });
    it("archive is recoverable and rejects lost revisions and unrelated owners", async () => {
      const u = await learner(),
        other = await learner(),
        l = await published();
      const a = await labs.createAttempt(u.id, l.id);
      const archived = await labs.archive(u.id, a.id, a.revision, true);
      expect(archived.archivedAt).not.toBeNull();
      await expect(
        labs.saveAttempt(u.id, a.id, archived.revision, a.payload),
      ).rejects.toThrow("مقفلة");
      await expect(
        labs.archive(other.id, a.id, archived.revision, false),
      ).rejects.toThrow("غير موجودة");
      const restored = await labs.archive(u.id, a.id, archived.revision, false);
      expect(restored.archivedAt).toBeNull();
      expect(restored.payload).toEqual(a.payload);
      await expect(labs.archive(u.id, a.id, a.revision, true)).rejects.toThrow(
        "تغيّرت",
      );
    });
    it("submission/review notifications commit once with the authoritative result", async () => {
      const u = await learner(),
        l = await published();
      let a = await labs.createAttempt(u.id, l.id);
      a = await labs.saveAttempt(u.id, a.id, a.revision, {
        ...(a.payload as object),
        notes: "اختبار معاملة قاعدة البيانات، وليس حلًا لطالب حقيقي.",
      });
      a = await labs.submit(u.id, a.id, a.revision);
      expect(a.score).toBeNull();
      expect(
        await prisma.notification.count({
          where: { userId: mentorId, dedupeKey: `lab-submitted:${a.id}` },
        }),
      ).toBe(1);
      await expect(labs.submit(u.id, a.id, a.revision)).rejects.toThrow(
        "مقفلة",
      );
      await labs.review({ id: mentorId, role: "MENTOR" } as never, a.id, {
        revision: a.revision,
        verdict: "changes_requested",
        feedback: "ملاحظات اختبار فقط؛ أكمل الاختبارات والحل قبل الاعتماد.",
        criteria: definition.rubric.map((c) => ({
          id: c.id,
          points: 0,
          comment: "QA",
        })),
      });
      expect(
        await prisma.notification.count({
          where: { userId: u.id, dedupeKey: `lab-reviewed:${a.id}` },
        }),
      ).toBe(1);
    });
  },
);
