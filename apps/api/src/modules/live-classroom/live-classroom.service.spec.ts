import {
  ForbiddenException,
  ConflictException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TokenVerifier } from "livekit-server-sdk";
import type { AuthUser } from "@etra/types";
import type { LiveClassroom, LiveClassroomAdmission } from "@prisma/client";
import { SessionAccessService } from "../sessions/session-access.service";
import {
  LiveClassroomService,
  CLASSROOM_ROOM_PREFIX,
} from "./live-classroom.service";
import { LivekitService } from "./livekit.service";
import { LiveHealthService } from "./live-health.service";
import { LiveRoomActivityService } from "./live-room-activity.service";
import { LiveMeetingService } from "./live-meeting.service";
import { LiveReconcilerService } from "./live-reconciler.service";
import request from "supertest";
import { staffHttpApp } from "./staff-access.http-fixture";
import { LiveAdminService } from "./live-admin.service";

const STUDENT = {
  id: "11111111-1111-4111-8111-111111111111",
  role: "STUDENT",
  fullName: "Student",
} as AuthUser;
const MENTOR = {
  id: "22222222-2222-4222-8222-222222222222",
  role: "MENTOR",
  fullName: "Mentor",
} as AuthUser;
const ADMIN = {
  id: "33333333-3333-4333-8333-333333333333",
  role: "ADMIN",
  fullName: "Admin",
} as AuthUser;
const OTHER = { ...MENTOR, id: "44444444-4444-4444-8444-444444444444" };
const KEY = "local-test-key";
const SECRET = "local-test-secret-at-least-thirty-two-characters";

function build() {
  const session = {
    id: "session",
    mentorId: MENTOR.id,
    courseId: "course",
    delivery: "EXTERNAL" as string,
    status: "SCHEDULED",
    startAt: new Date(Date.now() - 60_000),
    endAt: new Date(Date.now() + 3_600_000),
    participants: [
      { studentId: STUDENT.id, student: { fullName: STUDENT.fullName } },
    ],
  };
  let classroom: LiveClassroom | null = null;
  const admissions = new Map<string, LiveClassroomAdmission>();
  const repository = {
    findById: vi.fn(async (id = session.id) => id === session.id ? session : null),
    filterActiveCourseStudents: vi.fn(
      async (_course: string, ids: string[]) => ids,
    ),
  };
  const users = new Map(
    [STUDENT, MENTOR, ADMIN, OTHER].map((user) => [
      user.id,
      { ...user, status: "ACTIVE" },
    ]),
  );
  const tx = {
    $executeRaw: vi.fn(async () => 1),
    liveClassroom: {
      findUnique: vi.fn(async () => classroom),
      findFirst: vi.fn(async () => classroom),
      findMany: vi.fn(async () =>
        classroom?.state === "RUNNING" ? [classroom] : [],
      ),
      count: vi.fn(async () => (classroom?.state === "RUNNING" ? 1 : 0)),
      create: vi.fn(
        async ({
          data,
        }: {
          data: Pick<
            LiveClassroom,
            "sessionId" | "roomName" | "blockedUserIds"
          >;
        }) =>
          (classroom = {
            ...data,
            state: "RUNNING",
            retiredRoomNames: [],
            startedAt: new Date(),
            endedAt: null,
            endReason: null,
            chatEnabled: true,
          }),
      ),
      update: vi.fn(
        async ({
          data,
        }: {
          data: Omit<Partial<LiveClassroom>, "retiredRoomNames"> & {
            retiredRoomNames?: { push: string };
          };
        }) => {
          const { retiredRoomNames, ...rest } = data;
          classroom = { ...classroom!, ...rest };
          if (retiredRoomNames)
            classroom.retiredRoomNames.push(retiredRoomNames.push);
          return classroom;
        },
      ),
    },
    liveClassroomAdmission: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: { sessionId_userId: { userId: string } };
        }) => admissions.get(where.sessionId_userId.userId) ?? null,
      ),
      findMany: vi.fn(async () => [...admissions.values()]),
      upsert: vi.fn(async ({ create }: { create: LiveClassroomAdmission }) => {
        admissions.set(create.userId, create);
        return create;
      }),
      deleteMany: vi.fn(async () => {
        admissions.clear();
        return { count: 1 };
      }),
    },
    liveSession: { findUnique: vi.fn(async () => session) },
    liveMeeting: {
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => []),
      findFirst: vi.fn(async () => null),
    },
    liveRoomAudit: { create: vi.fn(async () => ({})), deleteMany: vi.fn(async () => ({ count: 0 })) },
    liveRoomHand: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    liveRoomGrant: {
      findMany: vi.fn(async () => []),
      findUnique: vi.fn(async () => null),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    liveRoomPoll: { updateMany: vi.fn(async () => ({ count: 0 })), deleteMany: vi.fn(async () => ({ count: 0 })) },
    liveRoomPresence: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
      findMany: vi.fn(async () => []),
      upsert: vi.fn(async () => ({})),
      update: vi.fn(async () => ({})),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    liveRoomMessage: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    user: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => {
        const user = users.get(where.id);
        return user?.status === "ACTIVE" ? user : null;
      }),
    },
  };
  const prisma = {
    ...tx,
    $transaction: vi.fn(async (callback) => callback(tx)),
  };
  const values: Record<string, string> = {
    LIVE_CLASSROOM_ENABLED: "true",
    LIVE_CLASSROOM_TEST_USER_IDS: [STUDENT, MENTOR, ADMIN, OTHER]
      .map((u) => u.id)
      .join(","),
    LIVEKIT_URL: "wss://live.example.test",
    LIVEKIT_API_KEY: KEY,
    LIVEKIT_API_SECRET: SECRET,
    SCHEDULER_ENABLED: "true",
  };
  const config = {
    get: (key: string) => values[key],
    set: (key: string, value: string) => {
      values[key] = value;
    },
  } as unknown as ConfigService;
  const livekit = new LivekitService(config);
  vi.spyOn(livekit, "create").mockResolvedValue({} as never);
  vi.spyOn(livekit, "close").mockResolvedValue();
  vi.spyOn(livekit, "rooms").mockResolvedValue([]);
  vi.spyOn(livekit, "participants").mockResolvedValue([]);
  vi.spyOn(livekit, "broadcast").mockResolvedValue();
  vi.spyOn(livekit, "remove").mockResolvedValue();
  vi.spyOn(livekit, "mute").mockResolvedValue();
  const health = new LiveHealthService();
  const activity = new LiveRoomActivityService(prisma as never, livekit);
  const service = new LiveClassroomService(
    prisma as never,
    new SessionAccessService(repository as never),
    livekit,
    config,
    health,
    activity,
  );
  const meetings = new LiveMeetingService(prisma as never, livekit, config, health, activity, service);
  const reconciler = new LiveReconcilerService(prisma as never, livekit, health, activity, service, meetings, config);
  return {
    service,
    reconciler,
    health,
    livekit,
    config,
    repository,
    prisma,
    session,
    users,
    admissions,
    get classroom() {
      return classroom!;
    },
  };
}

describe("Live classroom access and lifecycle", () => {
  let env: ReturnType<typeof build>;
  beforeEach(() => {
    env = build();
  });
  const claims = async (token: string) =>
    new TokenVerifier(KEY, SECRET).verify(token);
  async function start() {
    await env.service.start(MENTOR, "session");
    await env.reconciler.tick();
  }

  it("staff mode grants no administrative monitoring or implicit access to other roles", async () => {
    env.config.set("LIVE_CLASSROOM_ACCESS_MODE", "staff");
    env.config.set("LIVE_CLASSROOM_TEST_USER_IDS", "");
    const admin = new LiveAdminService(env.prisma as never, env.health, env.service, env.config);
    await expect(admin.room(MENTOR, "CLASSROOM", "session")).rejects.toBeInstanceOf(ForbiddenException);
    for (const role of ["STUDENT", "FINANCE", "AMBASSADOR"] as const) {
      expect(env.service.availability({ ...STUDENT, role })).toMatchObject({ enabled: false, meetings: false, admin: false });
    }
    env.config.set("LIVE_CLASSROOM_ENABLED", "false");
    expect(env.service.availability(ADMIN).enabled).toBe(false);
  });

  it("staff mode enforces real HTTP authentication, classroom ownership and student enrollment", async () => {
    env.config.set("LIVE_CLASSROOM_ACCESS_MODE", "staff");
    env.config.set("LIVE_CLASSROOM_TEST_USER_IDS", "");
    const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    env.session.id = id;
    const { app, bearer } = await staffHttpApp(env.service, env.prisma, env.users);
    const http = () => request(app.getHttpServer());
    try {
      await http().post(`/live-classroom/${id}/token`).expect(401);
      env.users.get(ADMIN.id)!.status = "SUSPENDED";
      await http().get(`/live-classroom/${id}`).set("Authorization", bearer(ADMIN.id)).expect(401);
      env.users.get(ADMIN.id)!.status = "ACTIVE";
      for (const staff of [ADMIN, MENTOR]) {
        const available = await http().get("/live-classroom/availability").set("Authorization", bearer(staff.id)).expect(200);
        expect(available.body).toMatchObject({ enabled: true, admin: staff.role === "ADMIN" });
      }
      await http().post(`/live-classroom/${id}/start`).set("Authorization", bearer(MENTOR.id)).expect(201);
      env.health.success(5, 0);
      const token = await http().post(`/live-classroom/${id}/token`).set("Authorization", bearer(MENTOR.id)).expect(201);
      expect((await claims(token.body.token)).video?.room).toBe(env.classroom.roomName);
      await http().get(`/live-classroom/${id}`).set("Authorization", bearer(ADMIN.id)).expect(200);
      for (const action of ["token", "start", "end"]) {
        await http().post(`/live-classroom/${id}/${action}`).set("Authorization", bearer(OTHER.id)).expect(403);
      }
      await http().get("/live-classroom/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb").set("Authorization", bearer(MENTOR.id)).expect(404);
      await http().post(`/live-classroom/${id}/token`).set("Authorization", bearer(STUDENT.id)).expect(404);
      // An ETRA_LIVE bootcamp session admits its enrolled students with no UUID allowlist.
      env.session.delivery = "ETRA_LIVE";
      const seen = await http().get(`/live-classroom/${id}`).set("Authorization", bearer(STUDENT.id)).expect(200);
      expect(seen.body).toMatchObject({ myRole: "student", canManage: false });
      env.session.delivery = "EXTERNAL";
      env.config.set("LIVE_CLASSROOM_TEST_USER_IDS", STUDENT.id);
      env.repository.filterActiveCourseStudents.mockResolvedValue([]);
      await http().post(`/live-classroom/${id}/token`).set("Authorization", bearer(STUDENT.id)).expect(403);
      env.repository.filterActiveCourseStudents.mockResolvedValue([STUDENT.id]);
      const student = await http().post(`/live-classroom/${id}/token`).set("Authorization", bearer(STUDENT.id)).expect(201);
      expect((await claims(student.body.token)).video?.canPublish).toBe(false);
      await http().post(`/live-classroom/${id}/end`).set("Authorization", bearer(STUDENT.id)).expect(403);
      const room = env.classroom.roomName;
      await env.service.reconcileRooms();
      expect(env.classroom.roomName).toBe(room);
      env.users.get(MENTOR.id)!.status = "SUSPENDED";
      await env.service.reconcileRooms();
      expect(env.classroom.roomName).not.toBe(room);
    } finally { await app.close(); }
  });

  /*
   * Regression (22 Nov 2026 bootcamp session): staff mode let the mentor schedule and
   * start an ETRA_LIVE classroom, but every enrolled student got 404 «الغرفة غير متاحة»
   * because students still needed a UUID allowlist entry. The session's own delivery
   * choice plus participation and current enrollment is the student's authorization.
   */
  it("admits enrolled students to an ETRA_LIVE bootcamp classroom without a UUID allowlist", async () => {
    for (const mode of ["staff", "allowlist"]) {
      env = build();
      env.config.set("LIVE_CLASSROOM_ACCESS_MODE", mode);
      env.config.set("LIVE_CLASSROOM_TEST_USER_IDS", mode === "staff" ? "" : MENTOR.id);
      env.session.delivery = "ETRA_LIVE";
      await start();
      env.health.success(5, 0);

      const status = await env.service.status(STUDENT, "session");
      expect(status).toMatchObject({ myRole: "student", canManage: false, state: "RUNNING" });
      const issued = await env.service.token(STUDENT, "session");
      const claim = await claims(issued.token);
      expect(claim.video?.room).toBe(env.classroom.roomName);
      expect(claim.video?.canPublish).toBe(false);

      // The 5-second reconciler must not treat the admitted student as revoked.
      const room = env.classroom.roomName;
      await env.service.reconcileRooms();
      expect(env.classroom.roomName).toBe(room);

      // Enrollment is still enforced, by the same reconciler.
      env.repository.filterActiveCourseStudents.mockResolvedValue([]);
      await expect(env.service.status(STUDENT, "session")).rejects.toBeInstanceOf(ForbiddenException);
      await env.service.reconcileRooms();
      expect(env.classroom.roomName).not.toBe(room);
    }
  });

  it("keeps the student gate closed for non-ETRA_LIVE sessions, strangers and the master switch", async () => {
    env.config.set("LIVE_CLASSROOM_ACCESS_MODE", "staff");
    env.config.set("LIVE_CLASSROOM_TEST_USER_IDS", "");
    env.session.delivery = "ETRA_LIVE";
    await start();
    env.health.success(5, 0);
    const stranger = { ...STUDENT, id: "55555555-5555-4555-8555-555555555555" } as AuthUser;
    env.users.set(stranger.id, { ...stranger, status: "ACTIVE" });
    await expect(env.service.token(stranger, "session")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(env.service.start(STUDENT, "session")).rejects.toBeInstanceOf(ForbiddenException);

    env.session.delivery = "EXTERNAL";
    await expect(env.service.status(STUDENT, "session")).rejects.toMatchObject({ status: 404 });
    await expect(env.service.token(STUDENT, "session")).rejects.toMatchObject({ status: 404 });

    env.session.delivery = "ETRA_LIVE";
    env.config.set("LIVE_CLASSROOM_ENABLED", "false");
    await expect(env.service.status(STUDENT, "session")).rejects.toMatchObject({ status: 404 });
  });

  it("defaults off and rejects users outside the private allowlist, including admins", async () => {
    env.config.set("LIVE_CLASSROOM_ENABLED", "false");
    expect(env.service.availability(ADMIN)).toMatchObject({ enabled: false, admin: false });
    await expect(env.service.start(ADMIN, "session")).rejects.toMatchObject({
      status: 404,
    });
    env.config.set("LIVE_CLASSROOM_ENABLED", "true");
    env.config.set("LIVE_CLASSROOM_TEST_USER_IDS", STUDENT.id);
    await expect(env.service.start(ADMIN, "session")).rejects.toMatchObject({
      status: 404,
    });
  });

  it("requires complete configuration and an enabled scheduler", async () => {
    env.config.set("LIVEKIT_API_SECRET", "");
    await expect(env.service.start(MENTOR, "session")).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    env.config.set("SCHEDULER_ENABLED", "false");
    expect(env.service.availability(STUDENT).enabled).toBe(false);
    expect(env.livekit.create).not.toHaveBeenCalled();
  });

  it("only the owning instructor or admin can start, end or block", async () => {
    await expect(env.service.start(STUDENT, "session")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(env.service.start(OTHER, "session")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await start();
    await expect(env.service.end(OTHER, "session")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      env.service.block(STUDENT, "session", MENTOR.id, true),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(env.service.end(ADMIN, "session")).resolves.toMatchObject({
      state: "ENDED",
    });
  });

  it("reuses the session enrollment policy and rejects revoked enrollment even with a historic participant row", async () => {
    await start();
    env.repository.filterActiveCourseStudents.mockResolvedValue([]);
    await expect(env.service.token(STUDENT, "session")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(env.repository.filterActiveCourseStudents).toHaveBeenCalledWith(
      "course",
      [STUDENT.id],
      expect.any(Date),
    );
    expect(env.admissions.size).toBe(0);
  });

  it("rejects non-participants, standalone mentoring and out-of-window sessions", async () => {
    await start();
    await expect(env.service.token(OTHER, "session")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    env.session.courseId = null as never;
    await expect(env.service.token(STUDENT, "session")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    env.session.courseId = "course";
    env.session.startAt = new Date(Date.now() + 3_600_000);
    await expect(env.service.token(STUDENT, "session")).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it("issues signed subscribe-only room-scoped tokens with server-generated identity and a 60-second expiry", async () => {
    await start();
    const result = await env.service.token(STUDENT, "session");
    const jwt = await claims(result.token);
    expect(jwt.sub).toBe(`etra-${STUDENT.id}`);
    expect(jwt.exp! - jwt.nbf!).toBe(60);
    expect(jwt.video).toMatchObject({
      room: env.classroom.roomName,
      roomJoin: true,
      canPublish: false,
      canSubscribe: true,
      canPublishData: false,
      canUpdateOwnMetadata: false,
    });
    expect(jwt.video?.room).not.toBe("a-different-room");
    expect(jwt.video?.roomAdmin).toBeUndefined();
    expect(env.classroom.roomName).toMatch(
      new RegExp(`^${CLASSROOM_ROOM_PREFIX}`),
    );
    await expect(
      new TokenVerifier(KEY, "wrong-secret").verify(result.token),
    ).rejects.toThrow();
  });

  it("permits only instructor/admin microphone, camera and screen sources without room administration", async () => {
    await start();
    for (const user of [MENTOR, ADMIN]) {
      const jwt = await claims(
        (await env.service.token(user, "session")).token,
      );
      expect(jwt.video).toMatchObject({
        canPublish: true,
        canPublishSources: [
          "microphone",
          "camera",
          "screen_share",
          "screen_share_audio",
        ],
        canPublishData: false,
      });
      expect(jwt.video?.roomAdmin).toBeUndefined();
    }
  });

  it("rejects the signed token after its initial-join expiry", async () => {
    await start();
    const result = await env.service.token(STUDENT, "session");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(Date.now() + 120_000));
      await expect(
        new TokenVerifier(KEY, SECRET).verify(result.token, 0),
      ).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  it("caps the initial-join TTL at the scheduled session end", async () => {
    await start();
    env.session.endAt = new Date(Date.now() + 45_000);
    const result = await env.service.token(STUDENT, "session");
    expect(result.expiresIn).toBeGreaterThan(40);
    expect(result.expiresIn).toBeLessThanOrEqual(45);
  });

  it("persists and serializes the per-user token rate limit", async () => {
    await start();
    await env.service.token(STUDENT, "session");
    await expect(env.service.token(STUDENT, "session")).rejects.toMatchObject({
      status: 429,
    });
    expect(env.prisma.$executeRaw).toHaveBeenCalled();
    env.admissions.get(STUDENT.id)!.lastIssuedAt = new Date(
      Date.now() - 11_000,
    );
    await expect(env.service.token(STUDENT, "session")).resolves.toHaveProperty(
      "token",
    );
  });

  it("blocks cached JWTs from the replacement room, denies new tokens and supports explicit unblocking", async () => {
    await start();
    const old = await env.service.token(STUDENT, "session");
    await env.service.block(MENTOR, "session", STUDENT.id, true);
    expect(env.classroom.roomName).not.toBe(old.roomName);
    expect((await claims(old.token)).video?.room).toBe(old.roomName);
    expect(env.livekit.close).toHaveBeenCalledWith(old.roomName);
    expect(env.classroom.retiredRoomNames).toContain(old.roomName);
    await expect(env.service.token(STUDENT, "session")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await env.service.block(ADMIN, "session", STUDENT.id, false);
    const fresh = await env.service.token(STUDENT, "session");
    expect((await claims(fresh.token)).video?.room).toBe(
      env.classroom.roomName,
    );
  });

  it("lets only an admin list and lift a student's live block from the bootcamp page", async () => {
    await start();
    await env.service.block(MENTOR, "session", STUDENT.id, true);
    const rooms = env.prisma.liveClassroom.findMany as unknown as ReturnType<typeof vi.fn>;
    const asCourseRoom = () => [{
      ...env.classroom,
      session: { title: "جلسة", startAt: env.session.startAt },
    }];
    Object.assign(env.prisma.liveRoomAudit, {
      findMany: vi.fn(async () => [{ roomRef: "session", targetIdentity: `etra-${STUDENT.id}`, actorId: MENTOR.id, createdAt: new Date() }]),
    });
    Object.assign(env.prisma.user, {
      findMany: vi.fn(async () => [{ id: STUDENT.id, fullName: "Student", email: null }, { id: MENTOR.id, fullName: "Mentor", email: null }]),
    });

    await expect(env.service.courseBlocks(MENTOR, "course")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(env.service.adminUnblockInCourse(MENTOR, "course", STUDENT.id)).rejects.toBeInstanceOf(ForbiddenException);

    rooms.mockImplementationOnce(async () => asCourseRoom());
    const listed = await env.service.courseBlocks(ADMIN, "course");
    expect(listed).toEqual([
      expect.objectContaining({
        userId: STUDENT.id,
        sessions: [expect.objectContaining({ sessionId: "session", blockedBy: "Mentor" })],
      }),
    ]);

    rooms.mockImplementationOnce(async () => [{ sessionId: "session" }]);
    expect(await env.service.adminUnblockInCourse(ADMIN, "course", STUDENT.id)).toEqual({ unblockedSessions: 1 });
    expect(env.classroom.blockedUserIds).not.toContain(STUDENT.id);
    expect(env.prisma.liveRoomAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "PARTICIPANT_UNBLOCKED", actorId: ADMIN.id, targetIdentity: `etra-${STUDENT.id}` }),
    });
    await expect(env.service.token(STUDENT, "session")).resolves.toHaveProperty("token");

    rooms.mockImplementationOnce(async () => []);
    await expect(env.service.adminUnblockInCourse(ADMIN, "course", STUDENT.id)).rejects.toThrow("غير موقوف");
  });

  it("ends transport idempotently, never restarts or modifies scheduling business status", async () => {
    await start();
    await env.service.end(MENTOR, "session");
    await env.service.end(MENTOR, "session");
    await expect(env.service.start(MENTOR, "session")).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(env.service.token(STUDENT, "session")).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(env.session.status).toBe("SCHEDULED");
  });

  it.each(["CANCELLED", "COMPLETED", "NO_SHOW"])(
    "reconciles %s sessions to a closed room",
    async (status) => {
      await start();
      env.session.status = status;
      await env.reconciler.tick();
      expect(env.classroom.state).toBe("ENDED");
      expect(env.livekit.close).toHaveBeenCalled();
    },
  );

  it("closes a room at the scheduled end even without an instructor action", async () => {
    await start();
    env.session.endAt = new Date(Date.now() - 1);
    await env.reconciler.tick();
    expect(env.classroom.state).toBe("ENDED");
  });

  it.each(["enrollment", "account", "allowlist"])(
    "rotates when an issued participant loses %s access, even offline",
    async (reason) => {
      await start();
      const old = await env.service.token(STUDENT, "session");
      if (reason === "enrollment")
        env.repository.filterActiveCourseStudents.mockResolvedValue([]);
      if (reason === "account") env.users.get(STUDENT.id)!.status = "SUSPENDED";
      if (reason === "allowlist")
        env.config.set("LIVE_CLASSROOM_TEST_USER_IDS", MENTOR.id);
      await env.reconciler.tick();
      expect(env.classroom.roomName).not.toBe(old.roomName);
    },
  );

  it("purges re-created retired rooms without touching unrelated LiveKit rooms", async () => {
    await start();
    const retired = env.classroom.roomName;
    await env.service.block(MENTOR, "session", STUDENT.id, true);
    vi.mocked(env.livekit.rooms).mockResolvedValue([
      { name: retired, creationTime: BigInt(Math.floor(Date.now() / 1000)) },
      { name: "unrelated" },
    ] as never);
    vi.mocked(env.livekit.close).mockClear();
    await env.reconciler.tick();
    expect(env.livekit.close).toHaveBeenCalledExactlyOnceWith(retired);
  });

  it("fails admissions closed if reconciliation has never succeeded", async () => {
    await env.service.start(MENTOR, "session");
    await expect(env.service.token(STUDENT, "session")).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it("reconciles at application bootstrap so an instructor can enter right after a deploy", async () => {
    await env.service.start(MENTOR, "session");
    env.reconciler.onApplicationBootstrap();
    await vi.waitFor(() => expect(env.health.healthy()).toBe(true));
    await expect(env.service.token(MENTOR, "session")).resolves.toHaveProperty(
      "token",
    );
  });

  it("fails admissions closed when the last successful reconciliation becomes stale", async () => {
    await start();
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 16_000);
    try {
      await expect(
        env.service.token(STUDENT, "session"),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
    } finally {
      clock.mockRestore();
    }
  });
});

describe("Live classroom roles, moderation and limits (1.60.0)", () => {
  let env: ReturnType<typeof build>;
  beforeEach(async () => {
    env = build();
    await env.service.start(MENTOR, "session");
    await env.reconciler.tick();
  });
  const claims = async (token: string) => new TokenVerifier(KEY, SECRET).verify(token);

  it("assigns immutable server-side roles: host, visible admin moderator, subscribe-only student", async () => {
    const roles = await Promise.all(
      [MENTOR, ADMIN, STUDENT].map(async (user) => {
        const jwt = await claims((await env.service.token(user, "session")).token);
        return [jwt.attributes?.role, jwt.video?.canPublish, jwt.video?.canUpdateOwnMetadata, jwt.video?.hidden];
      }),
    );
    expect(roles).toEqual([
      ["host", true, false, false],
      ["moderator", true, false, false],
      ["student", false, false, false],
    ]);
  });

  it("audits and announces an administrator joining instead of letting them observe silently", async () => {
    await env.service.token(ADMIN, "session");
    expect(env.prisma.liveRoomAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "ADMIN_JOINED", actorId: ADMIN.id }),
    });
    expect(env.livekit.broadcast).toHaveBeenCalledWith(
      env.classroom.roomName,
      "etra.room",
      expect.objectContaining({ type: "notice" }),
    );
  });

  it("lets only managers remove or mute, never the host or themselves, and only ever mutes", async () => {
    const student = `etra-${STUDENT.id}`;
    await expect(env.service.remove(STUDENT, "session", `etra-${MENTOR.id}`)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(env.service.remove(ADMIN, "session", `etra-${MENTOR.id}`)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(env.service.remove(MENTOR, "session", `etra-${MENTOR.id}`)).rejects.toBeInstanceOf(ForbiddenException);
    await env.service.remove(MENTOR, "session", student);
    expect(env.livekit.remove).toHaveBeenCalledWith(env.classroom.roomName, student);
    await expect(env.service.mute(OTHER, "session", student, "TR_abcd")).rejects.toBeInstanceOf(ForbiddenException);
    await env.service.mute(ADMIN, "session", student, "TR_abcd");
    expect(env.livekit.mute).toHaveBeenCalledWith(env.classroom.roomName, student, "TR_abcd");
    const actions = vi.mocked(env.prisma.liveRoomAudit.create).mock.calls.map((c) => ((c as unknown[])[0] as { data: { action: string } }).data.action);
    expect(actions).toEqual(expect.arrayContaining(["PARTICIPANT_REMOVED", "TRACK_MUTED"]));
  });

  it("refuses to open a room beyond the configured concurrent-room ceiling", async () => {
    await env.service.end(MENTOR, "session");
    const fresh = build();
    fresh.config.set("LIVE_MAX_CONCURRENT_ROOMS", "1");
    vi.mocked(fresh.prisma.liveMeeting.count).mockResolvedValue(1);
    await expect(fresh.service.start(MENTOR, "session")).rejects.toBeInstanceOf(ConflictException);
    expect(fresh.livekit.create).not.toHaveBeenCalled();
  });

  it("closes chat for learners while the host may still post, and records the policy change", async () => {
    await env.service.setChat(MENTOR, "session", false);
    expect(env.classroom.chatEnabled).toBe(false);
    const student = await env.service.actor(STUDENT, "session");
    expect(student).toMatchObject({ role: "student", canManage: false, chatEnabled: false });
    const activity = new LiveRoomActivityService(env.prisma as never, env.livekit);
    await expect(activity.post(student, { body: "hello", kind: "MESSAGE" })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      activity.post({ ...student, chatEnabled: true }, { body: "x", kind: "ANNOUNCEMENT" }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("mirrors SFU participants into presence without rotating authorized rooms", async () => {
    await env.service.token(STUDENT, "session");
    const room = env.classroom.roomName;
    vi.mocked(env.livekit.participants).mockResolvedValue([
      { sid: "PA_1", identity: `etra-${STUDENT.id}`, name: "Student", joinedAt: 1n, joinedAtMs: 0n, permission: { canPublish: false }, tracks: [], attributes: { role: "student" } },
    ] as never);
    await env.reconciler.tick();
    expect(env.classroom.roomName).toBe(room);
    expect(env.prisma.liveRoomPresence.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ identity: `etra-${STUDENT.id}`, role: "student" }) }),
    );
    expect(env.health.room(room)?.participants[0]).toMatchObject({ role: "student", canPublish: false });
  });

  it("rotates if the SFU reports a student with publish permission it was never granted", async () => {
    await env.service.token(STUDENT, "session");
    const room = env.classroom.roomName;
    vi.mocked(env.livekit.participants).mockResolvedValue([
      { sid: "PA_1", identity: `etra-${STUDENT.id}`, name: "S", joinedAt: 1n, joinedAtMs: 0n, permission: { canPublish: true }, tracks: [], attributes: {} },
    ] as never);
    await env.reconciler.tick();
    expect(env.classroom.roomName).not.toBe(room);
  });
});
