import type { AuthUser } from "@etra/types";
import { ConfigService } from "@nestjs/config";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { PrismaService } from "../src/database/prisma/prisma.service";
import { SessionAccessService } from "../src/modules/sessions/session-access.service";
import { PrismaSessionsRepository } from "../src/modules/sessions/sessions.prisma.repository";
import { LiveClassroomService } from "../src/modules/live-classroom/live-classroom.service";
import { LivekitService } from "../src/modules/live-classroom/livekit.service";
import { LiveHealthService } from "../src/modules/live-classroom/live-health.service";
import { LiveRoomActivityService } from "../src/modules/live-classroom/live-room-activity.service";
import { LiveMeetingService } from "../src/modules/live-classroom/live-meeting.service";
import { LiveReconcilerService } from "../src/modules/live-classroom/live-reconciler.service";
import { applyTestEnv, hasTestDatabase, resetTestSchema } from "./e2e-setup";

// This follows the repository's explicit, disposable TEST_DATABASE_URL convention.
// It never uses DATABASE_URL as an implicit test destination.
const describeDatabase = hasTestDatabase ? describe : describe.skip;

describeDatabase(
  "Classroom PostgreSQL migration, entitlement and concurrency",
  () => {
    let prisma: PrismaService;
    let student: AuthUser;
    let mentor: AuthUser;
    let sessionId: string;
    let courseId: string;
    let service: ReturnType<typeof makeStack>;
    let config: ConfigService;
    let configValues: Record<string, string>;
    let livekit: LivekitService;
    let meetings: LiveMeetingService;
    let admin: AuthUser;
    /** A fresh process: new in-memory health, same database. */
    const makeStack = () => {
      const health = new LiveHealthService();
      const activity = new LiveRoomActivityService(prisma, livekit);
      const classrooms = new LiveClassroomService(
        prisma,
        new SessionAccessService(new PrismaSessionsRepository(prisma)),
        livekit,
        config,
        health,
        activity,
      );
      const meetingService = new LiveMeetingService(prisma, livekit, config, health, activity, classrooms);
      const reconciler = new LiveReconcilerService(prisma, livekit, health, activity, classrooms, meetingService, config);
      return Object.assign(classrooms, { reconcile: () => reconciler.tick(), meetings: meetingService });
    };
    const makeService = makeStack;

    beforeAll(async () => {
      applyTestEnv();
      resetTestSchema();
      prisma = new PrismaService();
      await prisma.$connect();
      student = (await prisma.user.create({
        data: {
          email: "classroom-student@example.test",
          fullName: "Classroom student",
          role: "STUDENT",
          status: "ACTIVE",
        },
      })) as AuthUser;
      mentor = (await prisma.user.create({
        data: {
          email: "classroom-mentor@example.test",
          fullName: "Classroom mentor",
          role: "MENTOR",
          status: "ACTIVE",
        },
      })) as AuthUser;
      admin = (await prisma.user.create({
        data: {
          email: "classroom-admin@example.test",
          fullName: "Classroom admin",
          role: "ADMIN",
          status: "ACTIVE",
        },
      })) as AuthUser;
      const course = await prisma.course.create({
        data: {
          title: "Classroom test",
          slug: "classroom-test",
          mentorId: mentor.id,
          status: "PUBLISHED",
        },
      });
      courseId = course.id;
      await prisma.enrollment.create({
        data: { courseId, studentId: student.id },
      });
      const session = await prisma.liveSession.create({
        data: {
          title: "Classroom test",
          courseId,
          mentorId: mentor.id,
          startAt: new Date(Date.now() - 60_000),
          endAt: new Date(Date.now() + 3_600_000),
          participants: { create: { studentId: student.id } },
        },
      });
      sessionId = session.id;
      configValues = {
        LIVE_CLASSROOM_ENABLED: "true",
        LIVE_CLASSROOM_TEST_USER_IDS: `${student.id},${mentor.id},${admin.id}`,
        LIVE_MEETING_GUESTS_ENABLED: "true",
        LIVEKIT_URL: "wss://live.example.test",
        LIVEKIT_API_KEY: "test",
        LIVEKIT_API_SECRET: "test-secret-long-enough-for-local-only",
        SCHEDULER_ENABLED: "true",
      };
      config = new ConfigService(configValues);
      livekit = new LivekitService(config);
      vi.spyOn(livekit, "create").mockResolvedValue({} as never);
      vi.spyOn(livekit, "close").mockResolvedValue();
      vi.spyOn(livekit, "participants").mockResolvedValue([]);
      vi.spyOn(livekit, "rooms").mockResolvedValue([]);
      vi.spyOn(livekit, "broadcast").mockResolvedValue();
    });
    beforeEach(async () => {
      await prisma.liveClassroom.deleteMany();
      await prisma.enrollment.update({
        where: { studentId_courseId: { studentId: student.id, courseId } },
        data: { status: "ACTIVE" },
      });
      service = makeService();
      meetings = service.meetings;
      await service.start(mentor, sessionId);
      await service.reconcile();
    });
    afterAll(async () => {
      await prisma?.$disconnect();
    });

    it("allows one simultaneous issuance and persists the throttle across service instances", async () => {
      const results = await Promise.allSettled(
        Array.from({ length: 4 }, () => service.token(student, sessionId)),
      );
      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      for (const result of results) {
        if (result.status === "rejected")
          expect(result.reason).toMatchObject({ status: 429 });
      }
      const restarted = makeService();
      await restarted.reconcile();
      await expect(restarted.token(student, sessionId)).rejects.toMatchObject({
        status: 429,
      });
    });

    it("denies a revoked enrollment despite the retained session participant", async () => {
      await prisma.enrollment.update({
        where: { studentId_courseId: { studentId: student.id, courseId } },
        data: { status: "CANCELLED" },
      });
      await expect(service.token(student, sessionId)).rejects.toMatchObject({
        status: 403,
      });
      expect(
        await prisma.sessionParticipant.count({
          where: { sessionId, studentId: student.id },
        }),
      ).toBe(1);
    });

    it("persists blocks and retired room names across restarts", async () => {
      const old = await service.token(student, sessionId);
      await service.block(mentor, sessionId, student.id, true);
      const restarted = makeService();
      await restarted.reconcile();
      await expect(restarted.token(student, sessionId)).rejects.toMatchObject({
        status: 403,
      });
      const room = await prisma.liveClassroom.findUniqueOrThrow({
        where: { sessionId },
      });
      expect(room.retiredRoomNames).toContain(old.roomName);
      expect(room.roomName).not.toBe(old.roomName);
    });

    it("enforces invitation max-uses atomically under concurrent PostgreSQL redemption", async () => {
      const created = await meetings.create(admin, {
        title: "Concurrency meeting",
        hostId: mentor.id,
        inviteeIds: [],
        allowGuests: true,
        lobbyEnabled: true,
        participantsCanShare: false,
      });
      const link = await meetings.createLink(admin, created.id!, { expiresInHours: 1, maxUses: 2, allowGuests: true });
      const results = await Promise.allSettled(
        Array.from({ length: 6 }, (_, i) => meetings.guestJoin(link.token, `Guest ${i}`)),
      );
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
      const invite = await prisma.liveMeetingInvite.findFirstOrThrow({ where: { meetingId: created.id } });
      expect(invite.useCount).toBe(2);
      expect(invite.tokenHash).not.toContain(link.token);
      const guests = await prisma.liveMeetingParticipant.findMany({ where: { meetingId: created.id, role: "GUEST" } });
      expect(guests).toHaveLength(2);
      expect(guests.every((g) => g.status === "PENDING" && g.guestKeyHash?.length === 64)).toBe(true);
    });

    it("keeps a revoked link and a blocked seat closed across a restart", async () => {
      const created = await meetings.create(admin, {
        title: "Revocation meeting",
        hostId: mentor.id,
        inviteeIds: [student.id],
        allowGuests: false,
        lobbyEnabled: true,
        participantsCanShare: false,
      });
      const link = await meetings.createLink(mentor, created.id!, { expiresInHours: 1, allowGuests: false });
      const invite = await prisma.liveMeetingInvite.findFirstOrThrow({ where: { meetingId: created.id } });
      await meetings.revokeLink(mentor, created.id!, invite.id);
      const restarted = makeService();
      await restarted.reconcile();
      // A revoked link stays dead across restarts; its real holder is told why (410).
      await expect(restarted.meetings.redeem(admin, link.token)).rejects.toMatchObject({ status: 410 });
      await restarted.meetings.start(mentor, created.id!);
      await restarted.reconcile();
      await restarted.meetings.token({ type: "user", user: student }, created.id!);
      const seat = await prisma.liveMeetingParticipant.findFirstOrThrow({ where: { meetingId: created.id, userId: student.id } });
      await restarted.meetings.block(mentor, created.id!, seat.id, true);
      const again = makeService();
      await again.reconcile();
      await expect(again.meetings.token({ type: "user", user: student }, created.id!)).rejects.toMatchObject({ status: 403 });
      await again.meetings.end(admin, created.id!);
      const audits = await prisma.liveRoomAudit.findMany({ where: { roomRef: created.id }, orderBy: { createdAt: "asc" } });
      expect(audits.map((a) => a.action)).toEqual(
        expect.arrayContaining(["MEETING_CREATED", "INVITE_LINK_CREATED", "INVITE_LINK_REVOKED", "ROOM_STARTED", "PARTICIPANT_BLOCKED", "ROOM_ENDED"]),
      );
      expect(JSON.stringify(audits)).not.toContain(link.token);
    });

    it("refuses to exceed the concurrent-room ceiling across classrooms and meetings", async () => {
      const limited = new ConfigService({ ...configValues, LIVE_MAX_CONCURRENT_ROOMS: "1" });
      const original = config;
      config = limited;
      try {
        const stack = makeService();
        await stack.reconcile();
        const created = await stack.meetings.create(admin, {
          title: "Over capacity",
          hostId: mentor.id,
          inviteeIds: [],
          allowGuests: false,
          lobbyEnabled: true,
          participantsCanShare: false,
        });
        await expect(stack.meetings.start(mentor, created.id!)).rejects.toMatchObject({ status: 409 });
      } finally {
        config = original;
      }
    });
  },
);
