import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, it, expect, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { LAB_TEMPLATES } from "@etra/guidance-labs";
import { GuidanceLabsService } from "../src/modules/guidance-labs/guidance-labs.service";
import { NetworkLabsService } from "../src/modules/network-labs/network-labs.service";
import { GuidanceAccessService } from "../src/modules/guidance/core/guidance-access.service";
import { GuidanceAvailabilityService } from "../src/modules/guidance/core/guidance-availability.service";
import type { PrismaService } from "../src/database/prisma/prisma.service";
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
  TEST_DATABASE_URL,
} from "./e2e-setup";

// This suite tests actual SQL row locks and transactions, not mocked Prisma.
// Real immutable enrollment entitlements and mentor assignments are exercised too.
(hasTestDatabase ? describe : describe.skip)(
  "guidance lab PostgreSQL reliability",
  () => {
    let app: INestApplication,
      prisma: PrismaService,
      labs: GuidanceLabsService,
      trackId: string,
      mentorId: string,
      mentorProfileId: string,
      trackVersionId: string,
      packageId: string,
      packageVersionId: string;
    let n = 0;
    const definition = LAB_TEMPLATES.find((t) =>
      t.definition.title.startsWith("JavaScript ·"),
    )!.definition;
    const json = (v: unknown) =>
      JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
    const learner = async () => {
      const user = await prisma.user.create({
        data: {
          email: `lab-reliability-${++n}@etra.test`,
          fullName: "طالب اختبار SQL",
          role: "STUDENT",
          status: "ACTIVE",
        },
      });
      const enrollment = await prisma.guidanceEnrollment.create({
        data: {
          userId: user.id,
          trackId,
          trackVersionId,
          packageId,
          packageVersionId,
          status: "ACTIVE",
          paidAt: new Date(),
          startsAt: new Date(Date.now() - 86_400_000),
          endsAt: new Date(Date.now() + 28 * 86_400_000),
          entitlementSnapshot: [{ key: "labs.workspace_access", value: 1 }],
        },
      });
      await prisma.guidanceMentorAssignment.create({
        data: {
          enrollmentId: enrollment.id,
          mentorId: mentorProfileId,
          reason: "اختبار التعيين",
          assignedById: mentorId,
        },
      });
      return { ...user, enrollmentId: enrollment.id };
    };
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
            launchState: "OPEN",
            family: "PROGRAMMING",
          },
        })
      ).id;
      await prisma.guidanceLabAssignment.create({
        data: { trackId, mentorId, assignedById: mentorId },
      });
      trackVersionId = (
        await prisma.guidanceTrackVersion.create({
          data: { trackId, version: 1 },
        })
      ).id;
      packageId = (
        await prisma.guidancePackage.create({
          data: {
            slug: "lab-reliability",
            name: "باقة الاختبار",
            tier: "BASIC",
          },
        })
      ).id;
      packageVersionId = (
        await prisma.guidancePackageVersion.create({
          data: {
            packageId,
            version: 1,
            price: 349,
            durationWeeks: 4,
            summary: "باقة اختبار",
            outcome: "مخرج اختبار",
            entitlements: [{ key: "labs.workspace_access", value: 1 }],
            createdById: mentorId,
          },
        })
      ).id;
      mentorProfileId = (
        await prisma.guidanceMentor.create({
          data: {
            userId: mentorId,
            families: ["PROGRAMMING"],
            maxActive: 60,
            createdById: mentorId,
          },
        })
      ).id;
    });
    afterAll(async () => {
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
    it("requires the sold workspace right and stops writes on pause/refund while retaining owner evidence", async () => {
      const u = await learner(),
        l = await published();
      const a = await labs.createAttempt(u.id, l.id);
      expect(a.enrollmentId).toBe(u.enrollmentId);
      await prisma.guidanceEnrollment.update({
        where: { id: u.enrollmentId },
        data: { entitlementSnapshot: [] },
      });
      await expect(labs.createAttempt(u.id, l.id)).rejects.toThrow(
        "غير مشمولة",
      );
      await expect(
        labs.saveAttempt(u.id, a.id, a.revision, a.payload),
      ).rejects.toThrow();
      expect((await labs.getAttempt(u.id, a.id)).payload).toEqual(a.payload);
      await prisma.guidanceEnrollment.update({
        where: { id: u.enrollmentId },
        data: {
          status: "PAUSED",
          entitlementSnapshot: [
            { key: "labs.workspace_access", value: 1 },
            { key: "labs.post_access_days", value: 30 },
          ],
        },
      });
      await expect(labs.createAttempt(u.id, l.id)).rejects.toThrow(
        "غير مشمولة",
      );
      await prisma.guidanceEnrollment.update({
        where: { id: u.enrollmentId },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancelReason: "استرداد اختبار",
        },
      });
      await expect(
        labs.saveAttempt(u.id, a.id, a.revision, a.payload),
      ).rejects.toThrow();
      await expect(labs.getAttempt(u.id, a.id)).rejects.toThrow();
      expect(await prisma.guidanceLabAttempt.count({ where: { id: a.id } })).toBe(1);
    });
    it("the three-day grace is read-only and closes protected attempts without deleting work", async () => {
      const u = await learner(),
        l = await published();
      const a = await labs.createAttempt(u.id, l.id);
      await prisma.guidanceEnrollment.update({
        where: { id: u.enrollmentId },
        data: {
          status: "EXPIRED",
          endsAt: new Date(Date.now() - 86_400_000),
          entitlementSnapshot: [
            { key: "labs.workspace_access", value: 1 },
            { key: "labs.post_access_days", value: 30 },
          ],
        },
      });
      expect(a.enrollmentId).toBe(u.enrollmentId);
      expect((await labs.getAttempt(u.id, a.id)).canRequestReview).toBe(false);
      await expect(labs.createAttempt(u.id, l.id)).rejects.toThrow();
      await expect(labs.saveAttempt(u.id, a.id, a.revision, a.payload)).rejects.toThrow();
      await expect(labs.submit(u.id, a.id, a.revision)).rejects.toThrow();
      expect(
        await prisma.guidanceLabAttempt.findUnique({
          where: { id: a.id },
          select: { status: true },
        }),
      ).toEqual({ status: "draft" });
      expect(
        await prisma.notification.count({
          where: { dedupeKey: `guidance-lab-submitted:${a.id}` },
        }),
      ).toBe(0);
      await prisma.guidanceEnrollment.update({
        where: { id: u.enrollmentId },
        data: { endsAt: new Date(Date.now() - 31 * 86_400_000) },
      });
      await expect(
        labs.saveAttempt(u.id, a.id, a.revision, a.payload),
      ).rejects.toThrow();
      await expect(labs.getAttempt(u.id, a.id)).rejects.toThrow();
      expect(await prisma.guidanceLabAttempt.count({ where: { id: a.id } })).toBe(1);
    });
    it("grace preserves submitted work but does not reopen mentor reviews or learner resubmissions", async () => {
      const u = await learner(),
        l = await published();
      let a = await labs.createAttempt(u.id, l.id);
      a = await labs.saveAttempt(u.id, a.id, a.revision, {
        ...(a.payload as object),
        notes: "تسليم داخل المدة قبل اكتمال مراجعة المرشد.",
      });
      a = await labs.submit(u.id, a.id, a.revision);
      await prisma.guidanceEnrollment.update({
        where: { id: u.enrollmentId },
        data: {
          status: "EXPIRED",
          endsAt: new Date(Date.now() - 60_000),
          entitlementSnapshot: [
            { key: "labs.workspace_access", value: 1 },
            { key: "labs.post_access_days", value: 30 },
          ],
        },
      });
      await expect(labs.review(
        { id: mentorId, role: "MENTOR" } as never,
        a.id,
        {
          revision: a.revision,
          verdict: "changes_requested",
          feedback: "أكمل التدريب؛ خدمات مراجعة إضافية تحتاج مدة فعالة.",
          criteria: definition.rubric.map((c) => ({
            id: c.id,
            points: 0,
            comment: "QA",
          })),
        },
      )).rejects.toThrow();
      expect((await labs.getAttempt(u.id, a.id)).canRequestReview).toBe(false);
      await expect(labs.revise(u.id, a.id)).rejects.toThrow();
      expect(
        await prisma.guidanceLabAttempt.count({ where: { userId: u.id } }),
      ).toBe(1);
    });
    it("authoring assignment grants no student review access after mentor reassignment", async () => {
      const u = await learner(),
        l = await published();
      let a = await labs.createAttempt(u.id, l.id);
      a = await labs.saveAttempt(u.id, a.id, a.revision, {
        ...(a.payload as object),
        notes: "هذا وصف اختبار لتسليم اللاب.",
      });
      a = await labs.submit(u.id, a.id, a.revision);
      const other = await prisma.user.create({
        data: {
          email: `other-reviewer-${++n}@etra.test`,
          fullName: "مرشد بديل",
          role: "MENTOR",
          status: "ACTIVE",
        },
      });
      const profile = await prisma.guidanceMentor.create({
        data: {
          userId: other.id,
          families: ["PROGRAMMING"],
          maxActive: 60,
          createdById: mentorId,
        },
      });
      await prisma.guidanceMentorAssignment.updateMany({
        where: { enrollmentId: u.enrollmentId, status: "ACTIVE" },
        data: {
          status: "ENDED",
          endedAt: new Date(),
          endReason: "نقل للاختبار",
          endedById: mentorId,
        },
      });
      await prisma.guidanceMentorAssignment.create({
        data: {
          enrollmentId: u.enrollmentId,
          mentorId: profile.id,
          reason: "نقل للاختبار",
          assignedById: mentorId,
        },
      });
      await expect(
        labs.getReview({ id: mentorId, role: "MENTOR" } as never, a.id),
      ).rejects.toThrow("غير موجود");
      const queue = await labs.reviews(
        { id: mentorId, role: "MENTOR" } as never,
        trackId,
      );
      expect((queue as { id: string }[]).some((item) => item.id === a.id)).toBe(
        false,
      );
      expect(
        (await labs.getReview({ id: other.id, role: "MENTOR" } as never, a.id))
          .id,
      ).toBe(a.id);
      expect(
        await labs.audit({ id: mentorId, role: "MENTOR" } as never, trackId),
      ).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ attemptId: a.id })]),
      );
    });
    it("free network simulator permits its first submit then freezes SQL result and source", async () => {
      const u = await learner();
      const networks = app.get(NetworkLabsService);
      // Free scenarios follow the private Guidance rollout: refused until the account can see Guidance.
      await expect(networks.create(u.id, { scenarioId: "shutdown" })).rejects.toThrow("اللاب غير متاح");
      const available = vi.spyOn(app.get(GuidanceAvailabilityService), "isAvailable").mockResolvedValue(true);
      const visible = vi.spyOn(app.get(GuidanceAccessService), "isVisible").mockResolvedValue(true);
      const a = await networks.create(u.id, { scenarioId: "shutdown" });
      await networks.mutate(u.id, a.id, "submit", { revision: 0 });
      for (const data of [
        { payload: json({ altered: true }) },
        { score: 100, passed: true },
        { status: "active" },
      ]) {
        await expect(
          prisma.networkLabAttempt.update({ where: { id: a.id }, data }),
        ).rejects.toThrow();
      }
      await expect(
        prisma.networkLabAttempt.delete({ where: { id: a.id } }),
      ).rejects.toThrow();
      visible.mockRestore();
      available.mockRestore();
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
      for (const data of [
        { payload: json({ files: [], links: [], notes: "tampered" }) },
        { definition: json({ ...definition, title: "tampered" }) },
        { enrollmentId: null },
      ]) {
        await expect(
          prisma.guidanceLabAttempt.update({ where: { id: a.id }, data }),
        ).rejects.toThrow();
      }
      await expect(
        prisma.guidanceLabAttempt.delete({ where: { id: a.id } }),
      ).rejects.toThrow();
      expect(
        await prisma.notification.count({
          where: { userId: mentorId, dedupeKey: `guidance-lab-submitted:${a.id}` },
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
          where: {
            userId: u.id,
            dedupeKey: `guidance-lab:${a.id}:changes_requested`,
          },
        }),
      ).toBe(1);
      await expect(
        prisma.guidanceLabAttempt.update({
          where: { id: a.id },
          data: { score: 100, passed: true },
        }),
      ).rejects.toThrow();
      await expect(
        prisma.guidanceLabAttempt.update({
          where: { id: a.id },
          data: { status: "draft" },
        }),
      ).rejects.toThrow();
      await expect(
        prisma.guidanceLabAttempt.delete({ where: { id: a.id } }),
      ).rejects.toThrow();
    });
  },
);
