import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TokenVerifier, TrackSource } from "livekit-server-sdk";
import type { AuthUser } from "@etra/types";
import { LivekitService } from "./livekit.service";
import { LiveHealthService } from "./live-health.service";
import { LiveRoomActivityService } from "./live-room-activity.service";
import { LiveClassroomService } from "./live-classroom.service";
import { LiveMeetingService, sha256 } from "./live-meeting.service";
import { userIdentity } from "./live-room.config";
import request from "supertest";
import { staffHttpApp } from "./staff-access.http-fixture";

const user = (id: string, role: string, fullName: string) => ({ id, role, fullName }) as AuthUser;
const ADMIN = user("33333333-3333-4333-8333-333333333333", "ADMIN", "Admin");
const HOST = user("22222222-2222-4222-8222-222222222222", "MENTOR", "Host");
const INVITEE = user("11111111-1111-4111-8111-111111111111", "STUDENT", "Invitee");
const STRANGER = user("44444444-4444-4444-8444-444444444444", "STUDENT", "Stranger");
const KEY = "local-test-key";
const SECRET = "local-test-secret-at-least-thirty-two-characters";

type Row = Record<string, unknown> & { id: string };

/** Small in-memory stand-in for the Prisma models the meeting service touches. */
function table() {
  const rows = new Map<string, Row>();
  const matches = (row: Row, where: Record<string, unknown> = {}) =>
    Object.entries(where).every(([key, value]) => {
      if (key === "meetingId_userId") {
        const v = value as { meetingId: string; userId: string };
        return row.meetingId === v.meetingId && row.userId === v.userId;
      }
      if (value && typeof value === "object" && !(value instanceof Date)) {
        const op = value as { lt?: number; gt?: Date; in?: unknown[] };
        if ("lt" in op) return (row[key] as number) < (op.lt as number);
        if ("gt" in op) return (row[key] as Date) > (op.gt as Date);
        if ("in" in op) return op.in!.includes(row[key]);
        return true;
      }
      return row[key] === value;
    });
  const api = {
    rows,
    findUnique: vi.fn(async ({ where }: { where: Record<string, unknown> }) => [...rows.values()].find((r) => matches(r, where)) ?? null),
    findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => [...rows.values()].find((r) => matches(r, where)) ?? null),
    findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) => [...rows.values()].filter((r) => matches(r, where))),
    count: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) => [...rows.values()].filter((r) => matches(r, where)).length),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: crypto.randomUUID(), createdAt: new Date(), useCount: 0, revokedAt: null, lastIssuedAt: null, retiredRoomNames: [], status: "INVITED", role: "PARTICIPANT", maxUses: null, ...data } as Row;
      rows.set(row.id, row);
      return row;
    }),
    createMany: vi.fn(async ({ data }: { data: Record<string, unknown>[] }) => {
      for (const d of data) await api.create({ data: d });
      return { count: data.length };
    }),
    update: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const row = [...rows.values()].find((r) => matches(r, where))!;
      for (const [k, v] of Object.entries(data)) {
        if (v && typeof v === "object" && "push" in (v as object)) (row[k] as unknown[]).push((v as { push: unknown }).push);
        else row[k] = v;
      }
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const hits = [...rows.values()].filter((r) => matches(r, where));
      for (const row of hits)
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === "object" && "increment" in (v as object)) row[k] = (row[k] as number) + (v as { increment: number }).increment;
          else row[k] = v;
        }
      return { count: hits.length };
    }),
    upsert: vi.fn(async ({ where, create, update }: { where: Record<string, unknown>; create: Record<string, unknown>; update: Record<string, unknown> }) => {
      const row = [...rows.values()].find((r) => matches(r, where));
      if (row) return Object.assign(row, update);
      return api.create({ data: create });
    }),
    deleteMany: vi.fn(async () => ({ count: 0 })),
  };
  return api;
}

/** In-memory grants, polls and votes (composite keys, `include: { votes }`). */
function roomStores() {
  type Grant = { roomKind: string; roomRef: string; identity: string; speak: boolean; share: boolean };
  type Poll = Row & { roomKind: string; roomRef: string; status: string; createdAt: Date };
  type Vote = { pollId: string; voterKey: string; option: number };
  const grants = new Map<string, Grant>();
  const key = (w: { roomKind: string; roomRef: string; identity: string }) => `${w.roomKind}|${w.roomRef}|${w.identity}`;
  const liveRoomGrant = {
    rows: grants,
    findMany: vi.fn(async ({ where }: { where: { roomKind: string; roomRef: string } }) =>
      [...grants.values()].filter((g) => g.roomKind === where.roomKind && g.roomRef === where.roomRef)),
    findUnique: vi.fn(async ({ where }: { where: { roomKind_roomRef_identity: Parameters<typeof key>[0] } }) => grants.get(key(where.roomKind_roomRef_identity)) ?? null),
    upsert: vi.fn(async ({ where, create, update }: { where: { roomKind_roomRef_identity: Parameters<typeof key>[0] }; create: Grant; update: Partial<Grant> }) => {
      const k = key(where.roomKind_roomRef_identity);
      const next = { ...(grants.get(k) ?? create), ...update } as Grant;
      grants.set(k, next);
      return next;
    }),
    deleteMany: vi.fn(async ({ where }: { where: { roomKind: string; roomRef: string; identity?: string } }) => {
      let count = 0;
      for (const [k, g] of grants)
        if (g.roomKind === where.roomKind && g.roomRef === where.roomRef && (where.identity === undefined || g.identity === where.identity)) {
          grants.delete(k);
          count++;
        }
      return { count };
    }),
  };
  const polls = new Map<string, Poll>();
  const votes = new Map<string, Vote>();
  let clock = Date.now();
  const withVotes = (p: Poll) => ({ ...p, votes: [...votes.values()].filter((v) => v.pollId === p.id) });
  const match = (p: Poll, where: Record<string, unknown> = {}) =>
    Object.entries(where).every(([k, v]) => (v && typeof v === "object" && "in" in (v as object) ? (v as { in: unknown[] }).in.includes(p[k]) : p[k] === v));
  const liveRoomPoll = {
    rows: polls,
    findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
      const p = [...polls.values()].find((row) => match(row, where));
      return p ? withVotes(p) : null;
    }),
    findMany: vi.fn(async ({ where, take }: { where: Record<string, unknown>; take?: number }) =>
      [...polls.values()].filter((row) => match(row, where)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, take ?? 100).map(withVotes)),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: crypto.randomUUID(), status: "OPEN", createdAt: new Date((clock += 1000)), closedAt: null, ...data } as unknown as Poll;
      polls.set(row.id, row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => Object.assign(polls.get(where.id)!, data)),
    updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      let count = 0;
      for (const p of polls.values())
        if (match(p, where)) {
          Object.assign(p, data);
          count++;
        }
      return { count };
    }),
    deleteMany: vi.fn(async () => ({ count: 0 })),
  };
  const liveRoomPollVote = {
    rows: votes,
    upsert: vi.fn(async ({ where, create, update }: { where: { pollId_voterKey: { pollId: string; voterKey: string } }; create: Vote; update: Partial<Vote> }) => {
      const k = `${where.pollId_voterKey.pollId}|${where.pollId_voterKey.voterKey}`;
      const next = { ...(votes.get(k) ?? create), ...update } as Vote;
      votes.set(k, next);
      return next;
    }),
  };
  return { liveRoomGrant, liveRoomPoll, liveRoomPollVote };
}

function build(overrides: Record<string, string> = {}) {
  const values: Record<string, string> = {
    LIVE_CLASSROOM_ENABLED: "true",
    SCHEDULER_ENABLED: "true",
    LIVE_CLASSROOM_TEST_USER_IDS: [ADMIN, HOST, INVITEE, STRANGER].map((u) => u.id).join(","),
    LIVEKIT_URL: "wss://live.example.test",
    LIVEKIT_API_KEY: KEY,
    LIVEKIT_API_SECRET: SECRET,
    LIVE_MEETING_GUESTS_ENABLED: "true",
    ...overrides,
  };
  const config = { get: (k: string) => values[k], set: (k: string, v: string) => (values[k] = v) } as unknown as ConfigService & { set(k: string, v: string): void };
  const users = new Map([ADMIN, HOST, INVITEE, STRANGER].map((u) => [u.id, { ...u, status: "ACTIVE", deletedAt: null }]));
  const meetings = table();
  const seats = table();
  const invites = table();
  const stores = roomStores();
  const tx = {
    $executeRaw: vi.fn(async () => 1),
    liveMeeting: {
      ...meetings,
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) =>
        meetings.create({ data: { status: "SCHEDULED", roomName: null, startedAt: null, endsAt: null, endReason: null, chatEnabled: true, maxParticipants: 12, ...data } }),
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const row = meetings.rows.get(where.id);
        return row ? { ...row, host: { id: row.hostId, fullName: "Host" } } : null;
      }),
    },
    liveMeetingParticipant: {
      ...seats,
      findMany: vi.fn(async ({ where }: { where: { meetingId: string } }) =>
        [...seats.rows.values()].filter((s) => s.meetingId === where.meetingId).map((s) => ({ ...s, user: s.userId ? users.get(s.userId as string) : null })),
      ),
    },
    liveMeetingInvite: invites,
    liveClassroom: { count: vi.fn(async () => 0) },
    liveRoomAudit: { create: vi.fn(async () => ({})) },
    liveRoomHand: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    ...stores,
    liveRoomPresence: { updateMany: vi.fn(async () => ({ count: 0 })), findMany: vi.fn(async () => []) },
    user: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.filter((id) => users.get(id)?.status === "ACTIVE").map((id) => users.get(id)!),
      ),
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => {
        const row = users.get(where.id) as ({ fullName: string; avatarUrl?: string | null } & object) | undefined;
        return row ? { fullName: row.fullName, avatarUrl: row.avatarUrl ?? null } : null;
      }),
    },
  };
  const prisma = { ...tx, $transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)) };
  const livekit = new LivekitService(config);
  vi.spyOn(livekit, "create").mockResolvedValue({} as never);
  vi.spyOn(livekit, "close").mockResolvedValue();
  vi.spyOn(livekit, "participants").mockResolvedValue([]);
  vi.spyOn(livekit, "broadcast").mockResolvedValue();
  vi.spyOn(livekit, "updatePublishing").mockResolvedValue();
  const health = new LiveHealthService();
  health.success(5, 0);
  const activity = new LiveRoomActivityService(prisma as never, livekit);
  const classrooms = new LiveClassroomService(prisma as never, {} as never, livekit, config, health, activity);
  const service = new LiveMeetingService(prisma as never, livekit, config, health, activity, classrooms);
  return { service, config, users, meetings, seats, invites, livekit, prisma, stores, activity };
}

describe("Independent meetings: lifecycle, invitations and guests", () => {
  let env: ReturnType<typeof build>;
  let id: string;
  beforeEach(async () => {
    env = build();
    const created = await env.service.create(ADMIN, {
      title: "مراجعة تقنية",
      hostId: HOST.id,
      inviteeIds: [INVITEE.id],
      allowGuests: true,
      lobbyEnabled: true,
      participantsCanShare: false,
    });
    id = created.id;
  });
  const claims = async (token: string) => new TokenVerifier(KEY, SECRET).verify(token);

  it("staff mode verifies real HTTP authorization without staff UUIDs and scopes every meeting", async () => {
    env = build({ LIVE_CLASSROOM_ACCESS_MODE: "staff", LIVE_CLASSROOM_TEST_USER_IDS: "", LIVE_MEETING_GUESTS_ENABLED: "false" });
    const other = user(STRANGER.id, "MENTOR", "Other mentor");
    env.users.set(other.id, { ...other, status: "ACTIVE", deletedAt: null });
    const { app, bearer } = await staffHttpApp(env.service, env.prisma, env.users);
    const http = () => request(app.getHttpServer());
    const dto = { title: "Staff meeting", hostId: HOST.id, inviteeIds: [other.id], allowGuests: false, lobbyEnabled: true, participantsCanShare: false };
    try {
      await http().post("/live-meetings").send(dto).expect(401);
      env.users.get(HOST.id)!.status = "SUSPENDED";
      await http().post("/live-meetings").set("Authorization", bearer(HOST.id)).send(dto).expect(401);
      env.users.get(HOST.id)!.status = "ACTIVE";
      await http().post("/live-meetings").set("Authorization", bearer(INVITEE.id)).send(dto).expect(403);
      await http().post("/live-meetings").set("Authorization", bearer(HOST.id)).send({ ...dto, hostId: other.id }).expect(403);
      await http().get("/live-meetings").set("Authorization", bearer(HOST.id)).expect(403);
      await http().get("/live-meetings/candidates").set("Authorization", bearer(HOST.id)).expect(403);
      await http().post("/live-meetings").set("Authorization", bearer(HOST.id)).send({ ...dto, inviteeIds: [INVITEE.id] }).expect(400);
      const created = await http().post("/live-meetings").set("Authorization", bearer(HOST.id)).send(dto).expect(201);
      id = created.body.id;
      await http().post(`/live-meetings/${id}/start`).set("Authorization", bearer(HOST.id)).expect(200);
      for (const staff of [HOST, ADMIN, other]) {
        const token = await http().post(`/live-meetings/${id}/token`).set("Authorization", bearer(staff.id)).expect(201);
        const jwt = await claims(token.body.token);
        expect(jwt.video?.room).toBe(env.meetings.rows.get(id)!.roomName);
        expect(jwt.attributes?.role).toBe(staff === HOST ? "host" : staff === ADMIN ? "moderator" : "participant");
      }
      await http().post(`/live-meetings/${id}/end`).set("Authorization", bearer(other.id)).expect(403);
      const second = await http().post("/live-meetings").set("Authorization", bearer(other.id)).send({ ...dto, hostId: other.id, inviteeIds: [] }).expect(201);
      for (const action of ["token", "start", "end"]) {
        await http().post(`/live-meetings/${second.body.id}/${action}`).set("Authorization", bearer(HOST.id)).expect(404);
      }
      await http().get("/live-meetings/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa").set("Authorization", bearer(HOST.id)).expect(404);
      await http().post(`/live-meetings/${id}/token`).set("Authorization", bearer(INVITEE.id)).expect(404);
      await http().post("/live-meetings/guest/join").send({ invite: "A".repeat(43), displayName: "Guest" }).expect(404);
      // Explicit room-scoped delegation grants management, never platform admin powers.
      await env.service.inviteUsers(HOST, id, { userIds: [other.id], role: "COHOST" });
      expect(await env.service.status({ type: "user", user: other }, id)).toMatchObject({ canManage: true, myRole: "cohost" });
      const room = env.meetings.rows.get(id)!.roomName;
      await env.service.reconcileRooms();
      expect(env.meetings.rows.get(id)!.roomName).toBe(room);
      env.users.get(HOST.id)!.status = "SUSPENDED";
      await env.service.reconcileRooms();
      expect(env.meetings.rows.get(id)!.roomName).not.toBe(room);
    } finally { await app.close(); }
  });

  it("without a host the creator hosts the meeting and can start it immediately", async () => {
    const created = await env.service.create(ADMIN, { title: "اجتماع فوري", inviteeIds: [INVITEE.id], allowGuests: false, lobbyEnabled: true, participantsCanShare: false });
    expect(env.meetings.rows.get(created.id)!.hostId).toBe(ADMIN.id);
    expect(created).toMatchObject({ canManage: true, myRole: "host" });
    const started = await env.service.start(ADMIN, created.id);
    expect(started.state).toBe("RUNNING");
  });

  it("only administrators create meetings, and never with inactive or out-of-pilot accounts", async () => {
    await expect(env.service.create(HOST, { title: "x x x", hostId: HOST.id, inviteeIds: [], allowGuests: false, lobbyEnabled: true, participantsCanShare: false })).rejects.toBeInstanceOf(ForbiddenException);
    env.users.get(STRANGER.id)!.status = "SUSPENDED";
    await expect(env.service.create(ADMIN, { title: "meeting", hostId: HOST.id, inviteeIds: [STRANGER.id], allowGuests: false, lobbyEnabled: true, participantsCanShare: false })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("gives admins one permanent, re-copyable meeting link that works like any invite", async () => {
    const tokenOf = (path: string) => path.replace("/meet/join/", "");
    const first = await env.service.shareLink(ADMIN, id);
    expect(first.path).toMatch(/^\/meet\/join\/[A-Za-z0-9_-]{43}$/);
    // Copyable again: same link, no new row, and the database holds only a hash.
    const again = await env.service.shareLink(ADMIN, id);
    expect(again.path).toBe(first.path);
    expect([...env.invites.rows.values()].filter((i) => i.label === "رابط الاجتماع")).toHaveLength(1);
    expect(JSON.stringify([...env.invites.rows.values()])).not.toContain(tokenOf(first.path));
    // The status marks it as the share link but never contains its secret.
    const status = await env.service.status({ type: "user", user: ADMIN }, id);
    const invites = "invites" in status ? status.invites : [];
    expect(invites.find((i) => i.id === first.inviteId)?.share).toBe(true);
    expect(JSON.stringify(status)).not.toContain(tokenOf(first.path));
    // Anyone holding it gets a waiting-room request, never more.
    await expect(env.service.redeem(STRANGER, tokenOf(first.path))).resolves.toMatchObject({ status: "PENDING" });
    // Guests can ask to join through it because this meeting allows guests.
    await expect(env.service.guestJoin(tokenOf(first.path), "ضيف الشراكة")).resolves.toMatchObject({ status: "PENDING" });
  });

  it("keeps the meeting link admin-only and lets an admin reset it and change who may enter", async () => {
    await expect(env.service.shareLink(HOST, id)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(env.service.updateAccess(HOST, id, { lobbyEnabled: false })).rejects.toBeInstanceOf(ForbiddenException);
    const old = await env.service.shareLink(ADMIN, id);
    const fresh = await env.service.shareLink(ADMIN, id, { reset: true });
    expect(fresh.path).not.toBe(old.path);
    await expect(env.service.redeem(STRANGER, old.path.replace("/meet/join/", ""))).rejects.toThrow(/استُبدل برابط جديد/);
    // Guests off: the meeting link stops accepting guests at once.
    await env.service.updateAccess(ADMIN, id, { allowGuests: false });
    await expect(env.service.guestJoin(fresh.path.replace("/meet/join/", ""), "ضيف")).rejects.toBeInstanceOf(ForbiddenException);
    expect((await env.service.shareLink(ADMIN, id)).allowGuests).toBe(false);
    // Open access: account holders with the link walk straight in.
    await env.service.updateAccess(ADMIN, id, { lobbyEnabled: false });
    await expect(env.service.redeem(STRANGER, fresh.path.replace("/meet/join/", ""))).resolves.toMatchObject({ status: "ADMITTED" });
  });

  it("lets the host grant screen sharing live, carries it into the next token, and withdraws it", async () => {
    await env.service.start(HOST, id);
    const target = userIdentity(INVITEE.id);
    const before = await claims((await env.service.token({ type: "user", user: INVITEE }, id)).token);
    expect(before.video?.canPublishSources).toEqual(["microphone", "camera"]);
    // Only someone who manages the meeting may grant, and never to the host.
    await expect(env.service.grant(INVITEE, id, { identity: target, share: true })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(env.service.grant(HOST, id, { identity: userIdentity(HOST.id), share: true })).rejects.toBeInstanceOf(BadRequestException);
    await expect(env.service.grant(HOST, id, { identity: target, share: true })).resolves.toMatchObject({ speak: false, share: true });
    expect(env.livekit.updatePublishing).toHaveBeenLastCalledWith(expect.any(String), target, [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO]);
    await expect(env.service.status({ type: "user", user: INVITEE }, id)).resolves.toMatchObject({ myGrant: { share: true }, canPublish: true });
    // Reconnecting keeps the grant (the token reads it), past the 10 s re-issue guard.
    [...env.seats.rows.values()].find((s) => s.userId === INVITEE.id)!.lastIssuedAt = new Date(Date.now() - 60_000);
    const after = await claims((await env.service.token({ type: "user", user: INVITEE }, id)).token);
    expect(after.video?.canPublishSources).toEqual(["microphone", "camera", "screen_share", "screen_share_audio"]);
    // Withdrawn: back to the meeting policy, and the grant row is gone.
    await env.service.grant(HOST, id, { identity: target, share: false });
    expect(env.livekit.updatePublishing).toHaveBeenLastCalledWith(expect.any(String), target, [TrackSource.MICROPHONE, TrackSource.CAMERA]);
    expect(env.stores.liveRoomGrant.rows.size).toBe(0);
  });

  it("clears grants when the meeting ends", async () => {
    await env.service.start(HOST, id);
    await env.service.token({ type: "user", user: INVITEE }, id);
    await env.service.grant(HOST, id, { identity: userIdentity(INVITEE.id), share: true });
    expect(env.stores.liveRoomGrant.rows.size).toBe(1);
    await env.service.end(HOST, id);
    expect(env.stores.liveRoomGrant.rows.size).toBe(0);
  });

  it("runs polls: the host asks, everyone votes once (changeable), only counts are ever shown", async () => {
    await env.service.start(HOST, id);
    await env.service.token({ type: "user", user: INVITEE }, id);
    const host = await env.service.actor({ type: "user", user: HOST }, id);
    const invitee = await env.service.actor({ type: "user", user: INVITEE }, id);
    await expect(env.activity.createPoll(invitee, { question: "أيهما أوضح؟", options: ["أ", "ب"] })).rejects.toBeInstanceOf(ForbiddenException);
    const poll = await env.activity.createPoll(host, { question: "هل الشرح واضح؟", options: ["نعم", "إلى حد ما", "لا"] });
    expect(poll).toMatchObject({ status: "OPEN", counts: [0, 0, 0], total: 0, myVote: null });
    await expect(env.activity.vote(invitee, poll.id, 1)).resolves.toMatchObject({ counts: [0, 1, 0], total: 1, myVote: 1 });
    // Changing one's answer moves the vote; it never counts twice.
    await expect(env.activity.vote(invitee, poll.id, 0)).resolves.toMatchObject({ counts: [1, 0, 0], total: 1, myVote: 0 });
    await expect(env.activity.vote(host, poll.id, 0)).resolves.toMatchObject({ counts: [2, 0, 0], total: 2 });
    await expect(env.activity.vote(invitee, poll.id, 7)).rejects.toBeInstanceOf(ConflictException);
    // Nobody learns who voted for what — not in the list, not in the broadcast.
    const listed = await env.activity.polls(invitee);
    expect(JSON.stringify(listed)).not.toContain(userIdentity(HOST.id));
    expect(JSON.stringify(vi.mocked(env.livekit.broadcast).mock.calls)).not.toContain("voterKey");
    // A new poll closes the previous one; a closed poll takes no more votes.
    const second = await env.activity.createPoll(host, { question: "التالي؟", options: ["مثال", "تمرين"] });
    const all = await env.activity.polls(host);
    expect(all.map((p) => p.status)).toEqual(["CLOSED", "OPEN"]);
    await expect(env.activity.vote(invitee, poll.id, 1)).rejects.toBeInstanceOf(ConflictException);
    await expect(env.activity.closePoll(invitee, second.id)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(env.activity.closePoll(host, second.id)).resolves.toMatchObject({ status: "CLOSED" });
  });

  it("signs the current platform name and a safe photo into the token, never a forged one", async () => {
    Object.assign(env.users.get(INVITEE.id)!, { fullName: "ريم بعد التعديل", avatarUrl: "/uploads/avatars/reem.webp" });
    Object.assign(env.users.get(HOST.id)!, { avatarUrl: "javascript:alert(1)" });
    await env.service.start(HOST, id);
    const invitee = await claims((await env.service.token({ type: "user", user: INVITEE }, id)).token);
    expect(invitee.name).toBe("ريم بعد التعديل");
    expect(invitee.attributes).toMatchObject({ role: "participant", avatar: "/uploads/avatars/reem.webp" });
    const host = await claims((await env.service.token({ type: "user", user: HOST }, id)).token);
    expect(host.attributes?.avatar).toBeUndefined();
    await expect(env.service.status({ type: "user", user: INVITEE }, id)).resolves.toMatchObject({
      me: { name: "ريم بعد التعديل", avatarUrl: "/uploads/avatars/reem.webp" },
    });
  });

  it("hides a meeting from users without a seat (no IDOR by guessing the id)", async () => {
    await expect(env.service.status({ type: "user", user: STRANGER }, id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(env.service.status({ type: "user", user: INVITEE }, id)).resolves.toMatchObject({ myStatus: "INVITED", canManage: false });
  });

  it("stores only a hash of the invite secret and returns the secret once", async () => {
    const link = await env.service.createLink(HOST, id, { expiresInHours: 1, allowGuests: false });
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = [...env.invites.rows.values()][0]!;
    expect(stored.tokenHash).toBe(sha256(link.token));
    expect(JSON.stringify([...env.invites.rows.values()])).not.toContain(link.token);
    const status = await env.service.status({ type: "user", user: HOST }, id);
    expect(JSON.stringify(status)).not.toContain(link.token);
  });

  it("a forwarded link grants at most a lobby request, never host or admin rights", async () => {
    const link = await env.service.createLink(ADMIN, id, { expiresInHours: 1, allowGuests: false });
    await expect(env.service.redeem(STRANGER, link.token)).resolves.toMatchObject({ status: "PENDING" });
    const status = await env.service.status({ type: "user", user: STRANGER }, id);
    expect(status).toMatchObject({ canManage: false, myRole: "participant", myStatus: "PENDING" });
    await env.service.start(HOST, id);
    await expect(env.service.token({ type: "user", user: STRANGER }, id)).rejects.toBeInstanceOf(ForbiddenException);
    const seat = [...env.seats.rows.values()].find((s) => s.userId === STRANGER.id)!;
    await env.service.decide(HOST, id, seat.id, "ADMIT");
    const jwt = await claims((await env.service.token({ type: "user", user: STRANGER }, id)).token);
    expect(jwt.attributes?.role).toBe("participant");
    expect(jwt.video).toMatchObject({ canPublishSources: ["microphone", "camera"], canPublishData: false });
    expect(jwt.video?.roomAdmin).toBeUndefined();
  });

  it("tells a real link holder why the link is dead, but reveals nothing for an unknown link", async () => {
    // Only someone holding the real 256-bit secret learns the reason (410).
    const expired = await env.service.createLink(HOST, id, { expiresInHours: 1, allowGuests: false });
    [...env.invites.rows.values()][0]!.expiresAt = new Date(Date.now() - 1);
    await expect(env.service.redeem(STRANGER, expired.token)).rejects.toThrow(/انتهت صلاحية/);
    await expect(env.service.redeem(STRANGER, expired.token)).rejects.toBeInstanceOf(GoneException);

    const revoked = await env.service.createLink(HOST, id, { expiresInHours: 1, allowGuests: false });
    const revokedRow = [...env.invites.rows.values()].find((r) => r.tokenHash === sha256(revoked.token))!;
    await env.service.revokeLink(HOST, id, revokedRow.id);
    await expect(env.service.redeem(STRANGER, revoked.token)).rejects.toThrow(/أُوقف هذا الرابط/);

    const once = await env.service.createLink(HOST, id, { expiresInHours: 1, maxUses: 1, allowGuests: false });
    await env.service.redeem(STRANGER, once.token);
    await expect(env.service.guestJoin(once.token, "Guest")).rejects.toThrow(/بالعدد المسموح/);

    // An unknown secret: the same generic 404 as before, no hint it ever existed.
    await expect(env.service.redeem(STRANGER, sha256("forged").slice(0, 43))).rejects.toBeInstanceOf(NotFoundException);
    await expect(env.service.preview(sha256("forged").slice(0, 43))).rejects.toBeInstanceOf(NotFoundException);

    // The commonest case in practice: the host ended the meeting the link was for.
    const live = await env.service.createLink(HOST, id, { expiresInHours: 1, allowGuests: true });
    await env.service.start(HOST, id);
    await env.service.end(HOST, id);
    await expect(env.service.preview(live.token)).rejects.toThrow(/انتهى هذا الاجتماع/);
    await expect(env.service.guestJoin(live.token, "Guest")).rejects.toThrow(/انتهى هذا الاجتماع/);
  });

  it("previews a live link for the join page without consuming it", async () => {
    const link = await env.service.createLink(HOST, id, { expiresInHours: 1, maxUses: 1, allowGuests: true });
    await expect(env.service.preview(link.token)).resolves.toMatchObject({ title: "مراجعة تقنية", state: "WAITING", guestsAllowed: true, lobby: true });
    await expect(env.service.preview(link.token)).resolves.toMatchObject({ guestsAllowed: true });
    expect([...env.invites.rows.values()].find((r) => r.tokenHash === sha256(link.token))!.useCount).toBe(0);
    const members = await env.service.createLink(HOST, id, { expiresInHours: 1, allowGuests: false });
    await expect(env.service.preview(members.token)).resolves.toMatchObject({ guestsAllowed: false });
  });

  it("the first meeting link opens guest entry so anyone can join without an account, and respects a later opt-out", async () => {
    const closed = await env.service.create(ADMIN, { title: "اجتماع قديم", inviteeIds: [], allowGuests: false, lobbyEnabled: true, participantsCanShare: false });
    const link = await env.service.shareLink(ADMIN, closed.id);
    expect(link.allowGuests).toBe(true);
    expect(env.meetings.rows.get(closed.id)!.allowGuests).toBe(true);
    await expect(env.service.preview(link.path.replace("/meet/join/", ""))).resolves.toMatchObject({ guestsAllowed: true });
    await expect(env.service.guestJoin(link.path.replace("/meet/join/", ""), "زائر بلا حساب")).resolves.toMatchObject({ status: "PENDING" });
    // The admin turns guests off on purpose: a fresh link keeps that choice.
    await env.service.updateAccess(ADMIN, closed.id, { allowGuests: false });
    const fresh = await env.service.shareLink(ADMIN, closed.id, { reset: true });
    expect(fresh.allowGuests).toBe(false);
    // Never when the platform forbids guests.
    env.config.set("LIVE_MEETING_GUESTS_ENABLED", "false");
    const other = await env.service.create(ADMIN, { title: "اجتماع آخر", inviteeIds: [], lobbyEnabled: true, participantsCanShare: false });
    expect((await env.service.shareLink(ADMIN, other.id)).allowGuests).toBe(false);
  });

  it("new meetings accept guests by default when the platform allows them, and never otherwise", async () => {
    const open = await env.service.create(ADMIN, { title: "اجتماع فوري", inviteeIds: [], lobbyEnabled: true, participantsCanShare: false });
    expect(env.meetings.rows.get(open.id)!.allowGuests).toBe(true);
    env.config.set("LIVE_MEETING_GUESTS_ENABLED", "false");
    const closed = await env.service.create(ADMIN, { title: "اجتماع مغلق", inviteeIds: [], lobbyEnabled: true, participantsCanShare: false });
    expect(env.meetings.rows.get(closed.id)!.allowGuests).toBe(false);
  });

  it("never lets the use counter pass maxUses", async () => {
    const link = await env.service.createLink(HOST, id, { expiresInHours: 1, maxUses: 1, allowGuests: true });
    const results = await Promise.allSettled([
      env.service.guestJoin(link.token, "Guest A"),
      env.service.guestJoin(link.token, "Guest B"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect([...env.invites.rows.values()][0]!.useCount).toBe(1);
  });

  it("isolates guests: lobby first, voice-only grants, no management and a hashed key", async () => {
    const link = await env.service.createLink(HOST, id, { expiresInHours: 1, allowGuests: true });
    const joined = await env.service.guestJoin(link.token, "Visitor");
    expect(joined.status).toBe("PENDING");
    const seat = [...env.seats.rows.values()].find((s) => s.role === "GUEST")!;
    expect(seat.guestKeyHash).toBe(sha256(joined.guestKey));
    const principal = { type: "guest" as const, key: joined.guestKey };
    await env.service.start(HOST, id);
    await expect(env.service.token(principal, id)).rejects.toBeInstanceOf(ForbiddenException);
    await env.service.decide(HOST, id, seat.id, "ADMIT");
    const result = await env.service.token(principal, id);
    const jwt = await claims(result.token);
    expect(jwt.sub).toBe(`guest-${seat.id}`);
    expect(jwt.attributes?.role).toBe("guest");
    expect(jwt.video?.canPublishSources).toEqual(["microphone", "camera"]);
    await expect(env.service.status({ type: "guest", key: "x".repeat(43) }, id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("refuses guest links when guests are disabled platform-wide", async () => {
    env.config.set("LIVE_MEETING_GUESTS_ENABLED", "false");
    await expect(env.service.createLink(HOST, id, { expiresInHours: 1, allowGuests: true })).rejects.toBeInstanceOf(BadRequestException);
    const link = await env.service.createLink(HOST, id, { expiresInHours: 1, allowGuests: false });
    await expect(env.service.guestJoin(link.token, "Visitor")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("blocks a participant who already received a token by retiring the room", async () => {
    await env.service.start(HOST, id);
    await env.service.token({ type: "user", user: INVITEE }, id);
    const before = env.meetings.rows.get(id)!.roomName;
    const seat = [...env.seats.rows.values()].find((s) => s.userId === INVITEE.id)!;
    await env.service.block(HOST, id, seat.id, true);
    expect(env.meetings.rows.get(id)!.roomName).not.toBe(before);
    expect(env.livekit.close).toHaveBeenCalledWith(before);
    await expect(env.service.token({ type: "user", user: INVITEE }, id)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("separates ending from leaving: ending revokes links, cancelling a scheduled meeting needs no room", async () => {
    await env.service.createLink(HOST, id, { expiresInHours: 1, allowGuests: false });
    await env.service.start(HOST, id);
    await expect(env.service.end(INVITEE, id)).rejects.toBeInstanceOf(ForbiddenException);
    await env.service.end(HOST, id);
    expect(env.meetings.rows.get(id)).toMatchObject({ status: "ENDED", endReason: "HOST" });
    expect([...env.invites.rows.values()].every((i) => i.revokedAt)).toBe(true);
    await expect(env.service.start(HOST, id)).rejects.toBeInstanceOf(ConflictException);
  });

  it("does not allow starting long before the scheduled time", async () => {
    const later = await env.service.create(ADMIN, {
      title: "later meeting",
      hostId: HOST.id,
      startsAt: new Date(Date.now() + 3 * 3_600_000),
      inviteeIds: [],
      allowGuests: false,
      lobbyEnabled: true,
      participantsCanShare: false,
    });
    await expect(env.service.start(HOST, later.id)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe("Meeting status disclosure", () => {
  it("does not reveal the live room name to a lobby user", async () => {
    const env = build();
    const created = await env.service.create(ADMIN, { title: "lobby test", hostId: HOST.id, inviteeIds: [], allowGuests: false, lobbyEnabled: true, participantsCanShare: false });
    const link = await env.service.createLink(HOST, created.id!, { expiresInHours: 1, allowGuests: false });
    await env.service.redeem(STRANGER, link.token);
    await env.service.start(HOST, created.id!);
    const pending = await env.service.status({ type: "user", user: STRANGER }, created.id!);
    expect(pending).toMatchObject({ myStatus: "PENDING", roomName: null });
    expect(pending).not.toHaveProperty("seats");
    const host = await env.service.status({ type: "user", user: HOST }, created.id!);
    expect(host.roomName).toMatch(/^etra-meeting-v1-/);
  });
});
