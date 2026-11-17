import { createHash } from "node:crypto";
import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { AuthUser } from "@etra/types";
import { PrismaService } from "../../database/prisma/prisma.service";
import { LiveHealthService, type RoomSnapshot } from "./live-health.service";
import { LiveClassroomService } from "./live-classroom.service";
import { meetingDeadline } from "./live-meeting.service";
import { guestsEnabled, liveLimits, type RoomKind } from "./live-room.config";
import { CONNECTION_EVENT_PREFIX } from "./live-room-activity.service";
import { connectionIncidents } from "./live-incidents";

/** Parses the bounded JSON a browser connection report was stored with; anything else is dropped. */
export function connectionDetail(detail: string | null): { reason: string | null; downMs: number | null; online: boolean | null } {
  let parsed: Record<string, unknown> = {};
  try {
    const value: unknown = detail ? JSON.parse(detail) : {};
    if (value && typeof value === "object") parsed = value as Record<string, unknown>;
  } catch {
    /* legacy/free-text detail */
  }
  return {
    reason: typeof parsed.reason === "string" ? parsed.reason : null,
    downMs: typeof parsed.downMs === "number" ? parsed.downMs : null,
    online: typeof parsed.online === "boolean" ? parsed.online : null,
  };
}

type Alert = { level: "critical" | "warning" | "info"; code: string; message: string };
type Presence = {
  roomRef: string;
  identity: string;
  quality: string | null;
  packetLossPct: number | null;
  rttMs: number | null;
  jitterMs: number | null;
  clientReconnects: number;
  sampledAt: Date | null;
  joinedAt: Date;
  leftAt: Date | null;
};

const fingerprint = (roomName: string | null) =>
  roomName ? createHash("sha256").update(roomName).digest("hex").slice(0, 10) : null;

/**
 * Admin control center. Data sources are kept explicit in every payload:
 * "sfu" = LiveKit RoomService list from the last reconcile, "client" = browser
 * reported samples, "app" = ETRA database state. Nothing is estimated.
 */
@Injectable()
export class LiveAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly health: LiveHealthService,
    private readonly classrooms: LiveClassroomService,
    private readonly config: ConfigService,
  ) {}

  private require(user: AuthUser) {
    this.classrooms.requireEnabled(user);
    if (user.role !== "ADMIN") throw new ForbiddenException("للإدارة فقط");
  }

  private quality(rows: Presence[], snapshot: RoomSnapshot | null) {
    const now = Date.now();
    const open = rows.filter((r) => !r.leftAt);
    const fresh = open.filter((r) => r.sampledAt && now - r.sampledAt.getTime() < 120_000);
    const count = (q: string) => fresh.filter((r) => r.quality === q).length;
    const avg = (values: (number | null)[]) => {
      const nums = values.filter((v): v is number => typeof v === "number");
      return nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : null;
    };
    const recentJoins = rows.filter((r) => now - r.joinedAt.getTime() < 15 * 60_000);
    const perIdentity = new Map<string, number>();
    for (const r of recentJoins) perIdentity.set(r.identity, (perIdentity.get(r.identity) ?? 0) + 1);
    return {
      source: "client" as const,
      samples: fresh.length,
      excellent: count("excellent"),
      good: count("good"),
      poor: count("poor"),
      lost: count("lost"),
      avgPacketLossPct: avg(fresh.map((r) => r.packetLossPct)),
      avgJitterMs: avg(fresh.map((r) => r.jitterMs)),
      maxRttMs: fresh.reduce<number | null>((m, r) => (r.rttMs != null && (m == null || r.rttMs > m) ? r.rttMs : m), null),
      clientReconnects: open.reduce((sum, r) => sum + r.clientReconnects, 0),
      /** SFU sessions (new participant SIDs) per identity in 15 min, minus the first. */
      rejoins15m: [...perIdentity.values()].reduce((sum, n) => sum + Math.max(0, n - 1), 0),
      snapshotAt: snapshot?.observedAt ?? null,
    };
  }

  private alerts(input: {
    snapshot: RoomSnapshot | null;
    quality: ReturnType<LiveAdminService["quality"]>;
    hostIdentity: string | null;
    startedAt: Date | null;
    max: number;
  }): Alert[] {
    const alerts: Alert[] = [];
    if (!this.health.healthy())
      alerts.push({ level: "critical", code: "reconciler", message: "تعذّر التحقق من خدمة البث مؤخراً؛ الدخول الجديد متوقف احترازياً" });
    const live = input.snapshot?.participants ?? [];
    if (
      input.hostIdentity &&
      input.startedAt &&
      Date.now() - input.startedAt.getTime() > 5 * 60_000 &&
      input.snapshot &&
      !live.some((p) => p.identity === input.hostIdentity)
    )
      alerts.push({ level: "warning", code: "host_absent", message: "الغرفة مفتوحة والمضيف غير متصل منذ أكثر من ٥ دقائق" });
    if (input.quality.poor + input.quality.lost > 0)
      alerts.push({ level: "warning", code: "poor_quality", message: `${input.quality.poor + input.quality.lost} مشارك أبلغ متصفّحه عن اتصال ضعيف` });
    if (input.quality.rejoins15m >= 3)
      alerts.push({ level: "warning", code: "reconnects", message: `${input.quality.rejoins15m} إعادة دخول خلال ١٥ دقيقة` });
    if (live.length >= Math.ceil(input.max * 0.9))
      alerts.push({ level: "warning", code: "capacity", message: `الغرفة قريبة من الحد (${live.length}/${input.max})` });
    return alerts;
  }

  private liveSummary(snapshot: RoomSnapshot | null) {
    const participants = snapshot?.participants ?? [];
    return {
      source: "sfu" as const,
      observedAt: snapshot?.observedAt ?? null,
      participants: participants.length,
      publishers: participants.filter((p) => p.tracks.some((t) => !t.muted)).length,
      screenSharing: participants.some((p) => p.tracks.some((t) => t.source === "screen_share")),
      adminPresent: participants.some((p) => p.role === "moderator"),
    };
  }

  async overview(user: AuthUser) {
    this.require(user);
    const limits = liveLimits(this.config);
    const now = new Date();
    const [classrooms, meetings, upcomingSessions, upcomingMeetings, endedClassrooms, endedMeetings] = await Promise.all([
      this.prisma.liveClassroom.findMany({
        where: { state: "RUNNING" },
        include: {
          session: {
            select: { id: true, title: true, startAt: true, endAt: true, mentorId: true, mentor: { select: { fullName: true } }, course: { select: { id: true, title: true } } },
          },
        },
      }),
      this.prisma.liveMeeting.findMany({ where: { status: "RUNNING" }, include: { host: { select: { fullName: true } } } }),
      this.prisma.liveSession.findMany({
        where: {
          courseId: { not: null },
          deletedAt: null,
          status: "SCHEDULED",
          startAt: { gte: new Date(now.getTime() - 15 * 60_000), lte: new Date(now.getTime() + 7 * 86_400_000) },
          classroom: { is: null },
        },
        select: { id: true, title: true, startAt: true, endAt: true, mentor: { select: { fullName: true } }, course: { select: { id: true, title: true } } },
        orderBy: { startAt: "asc" },
        take: 30,
      }),
      this.prisma.liveMeeting.findMany({
        where: { status: "SCHEDULED" },
        include: { host: { select: { fullName: true } } },
        orderBy: { startsAt: "asc" },
        take: 30,
      }),
      this.prisma.liveClassroom.findMany({
        where: { state: "ENDED", endedAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } },
        include: { session: { select: { title: true, mentor: { select: { fullName: true } }, course: { select: { id: true, title: true } } } } },
        orderBy: { endedAt: "desc" },
        take: 50,
      }),
      this.prisma.liveMeeting.findMany({
        where: { status: { in: ["ENDED", "CANCELLED"] }, updatedAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } },
        include: { host: { select: { fullName: true } } },
        orderBy: { updatedAt: "desc" },
        take: 50,
      }),
    ]);
    const liveRefs = [...classrooms.map((c) => c.sessionId), ...meetings.map((m) => m.id)];
    const presence = liveRefs.length
      ? await this.prisma.liveRoomPresence.findMany({
          where: { roomRef: { in: liveRefs }, OR: [{ leftAt: null }, { joinedAt: { gte: new Date(now.getTime() - 15 * 60_000) } }] },
          select: { roomRef: true, identity: true, quality: true, packetLossPct: true, rttMs: true, jitterMs: true, clientReconnects: true, sampledAt: true, joinedAt: true, leftAt: true },
        })
      : [];
    const historyRefs = [...endedClassrooms.map((c) => c.sessionId), ...endedMeetings.map((m) => m.id)];
    const attendance = historyRefs.length
      ? await this.prisma.$queryRaw<{ roomRef: string; people: bigint }[]>`
          SELECT "roomRef", COUNT(DISTINCT "identity") AS people
          FROM "live_room_presence" WHERE "roomRef" = ANY(${historyRefs}::uuid[]) GROUP BY "roomRef"`
      : [];
    const people = new Map(attendance.map((row) => [row.roomRef, Number(row.people)]));
    const byRef = (ref: string) => presence.filter((p) => p.roomRef === ref);

    const live = [
      ...classrooms.map((c) => {
        const snapshot = this.health.room(c.roomName);
        const quality = this.quality(byRef(c.sessionId), snapshot);
        return {
          kind: "CLASSROOM" as RoomKind,
          id: c.sessionId,
          title: c.session.title,
          hostName: c.session.mentor.fullName,
          bootcamp: c.session.course,
          scheduledStart: c.session.startAt.toISOString(),
          scheduledEnd: c.session.endAt.toISOString(),
          startedAt: c.startedAt.toISOString(),
          max: limits.classroomParticipants,
          live: this.liveSummary(snapshot),
          quality,
          alerts: this.alerts({ snapshot, quality, hostIdentity: `etra-${c.session.mentorId}`, startedAt: c.startedAt, max: limits.classroomParticipants }),
          rotations: c.retiredRoomNames.length,
        };
      }),
      ...meetings.map((m) => {
        const snapshot = this.health.room(m.roomName);
        const quality = this.quality(byRef(m.id), snapshot);
        return {
          kind: "MEETING" as RoomKind,
          id: m.id,
          title: m.title,
          hostName: m.host.fullName,
          bootcamp: null,
          scheduledStart: m.startsAt.toISOString(),
          scheduledEnd: new Date(meetingDeadline(m)).toISOString(),
          startedAt: m.startedAt?.toISOString() ?? null,
          max: m.maxParticipants,
          live: this.liveSummary(snapshot),
          quality,
          alerts: this.alerts({ snapshot, quality, hostIdentity: `etra-${m.hostId}`, startedAt: m.startedAt, max: m.maxParticipants }),
          rotations: m.retiredRoomNames.length,
        };
      }),
    ];

    const history = [
      ...endedClassrooms.map((c) => ({
        kind: "CLASSROOM" as RoomKind,
        id: c.sessionId,
        title: c.session.title,
        hostName: c.session.mentor.fullName,
        bootcamp: c.session.course,
        state: "ENDED",
        startedAt: c.startedAt.toISOString(),
        endedAt: c.endedAt?.toISOString() ?? null,
        endReason: c.endReason,
        people: people.get(c.sessionId) ?? 0,
        interrupted: c.endReason === "SESSION_CHANGED" || c.endReason === "SYSTEM",
      })),
      ...endedMeetings.map((m) => ({
        kind: "MEETING" as RoomKind,
        id: m.id,
        title: m.title,
        hostName: m.host.fullName,
        bootcamp: null,
        state: m.status,
        startedAt: m.startedAt?.toISOString() ?? null,
        endedAt: m.endedAt?.toISOString() ?? null,
        endReason: m.endReason,
        people: people.get(m.id) ?? 0,
        interrupted: m.endReason === "SYSTEM",
      })),
    ].sort((a, b) => (b.endedAt ?? "").localeCompare(a.endedAt ?? ""));

    const upcoming = [
      ...upcomingSessions.map((s) => ({
        kind: "CLASSROOM" as RoomKind,
        id: s.id,
        title: s.title,
        hostName: s.mentor.fullName,
        bootcamp: s.course,
        startAt: s.startAt.toISOString(),
        endAt: s.endAt.toISOString(),
      })),
      ...upcomingMeetings.map((m) => ({
        kind: "MEETING" as RoomKind,
        id: m.id,
        title: m.title,
        hostName: m.host.fullName,
        bootcamp: null,
        startAt: m.startsAt.toISOString(),
        endAt: m.endsAt?.toISOString() ?? null,
      })),
    ].sort((a, b) => a.startAt.localeCompare(b.startAt));

    const totalParticipants = live.reduce((sum, room) => sum + room.live.participants, 0);
    return {
      generatedAt: now.toISOString(),
      health: this.health.snapshot(),
      limits: { ...limits, guestsEnabled: guestsEnabled(this.config) },
      totals: {
        liveRooms: live.length,
        liveParticipants: totalParticipants,
        alerts: live.reduce((sum, room) => sum + room.alerts.length, 0) + (this.health.healthy() ? 0 : 1),
      },
      live,
      upcoming,
      history,
      serverMetrics: {
        available: false,
        reason: "لا يوجد مصدر قياس موثوق لمعالج وذاكرة خادم البث داخل هذا المستودع؛ لا تُعرض أرقام تقديرية.",
      },
    };
  }

  async room(user: AuthUser, kind: string, id: string) {
    this.require(user);
    let roomName: string | null = null;
    let endedAt: Date | null = null;
    let base: Record<string, unknown>;
    if (kind === "CLASSROOM") {
      const c = await this.prisma.liveClassroom.findUnique({
        where: { sessionId: id },
        include: { session: { select: { title: true, startAt: true, endAt: true, mentor: { select: { fullName: true } }, course: { select: { id: true, title: true } } } } },
      });
      if (!c) throw new NotFoundException("لا توجد غرفة لهذه الجلسة بعد");
      roomName = c.state === "RUNNING" ? c.roomName : null;
      endedAt = c.endedAt;
      base = {
        kind, id, title: c.session.title, hostName: c.session.mentor.fullName, bootcamp: c.session.course,
        state: c.state, startedAt: c.startedAt.toISOString(), endedAt: c.endedAt?.toISOString() ?? null,
        endReason: c.endReason, chatEnabled: c.chatEnabled, blocked: c.blockedUserIds.length,
        rotations: c.retiredRoomNames.length, scheduledStart: c.session.startAt.toISOString(), scheduledEnd: c.session.endAt.toISOString(),
      };
    } else if (kind === "MEETING") {
      const m = await this.prisma.liveMeeting.findUnique({ where: { id }, include: { host: { select: { fullName: true } } } });
      if (!m) throw new NotFoundException("الاجتماع غير موجود");
      roomName = m.status === "RUNNING" ? m.roomName : null;
      endedAt = m.endedAt;
      base = {
        kind, id, title: m.title, hostName: m.host.fullName, bootcamp: null,
        state: m.status, startedAt: m.startedAt?.toISOString() ?? null, endedAt: m.endedAt?.toISOString() ?? null,
        endReason: m.endReason, chatEnabled: m.chatEnabled, rotations: m.retiredRoomNames.length,
        scheduledStart: m.startsAt.toISOString(), scheduledEnd: new Date(meetingDeadline(m)).toISOString(),
      };
    } else throw new NotFoundException("نوع غير معروف");
    const clientEvent = { startsWith: CONNECTION_EVENT_PREFIX };
    const [presence, audit, connection, messages] = await Promise.all([
      this.prisma.liveRoomPresence.findMany({ where: { roomKind: kind, roomRef: id }, orderBy: { joinedAt: "desc" }, take: 500 }),
      // Moderation/lifecycle actions and browser connection reports are listed apart,
      // so a flapping connection can never push real actions out of view.
      this.prisma.liveRoomAudit.findMany({ where: { roomKind: kind, roomRef: id, NOT: { action: clientEvent } }, orderBy: { createdAt: "desc" }, take: 100 }),
      this.prisma.liveRoomAudit.findMany({ where: { roomKind: kind, roomRef: id, action: clientEvent }, orderBy: { createdAt: "desc" }, take: 200 }),
      this.prisma.liveRoomMessage.groupBy({ by: ["kind"], where: { roomKind: kind, roomRef: id, deletedAt: null }, _count: { _all: true } }),
    ]);
    const snapshot = this.health.room(roomName);
    const latest = new Map<string, (typeof presence)[number]>();
    for (const row of presence) if (!row.leftAt && !latest.has(row.identity)) latest.set(row.identity, row);
    const actors = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(audit.map((a) => a.actorId).filter((v): v is string => !!v))] } },
      select: { id: true, fullName: true },
    });
    const actorName = new Map(actors.map((a) => [a.id, a.fullName]));
    const names = new Map(presence.map((row) => [row.identity, row.displayName]));
    return {
      ...base,
      live: {
        source: "sfu",
        observedAt: snapshot?.observedAt ?? null,
        participants: (snapshot?.participants ?? []).map((p) => {
          const sample = latest.get(p.identity);
          return {
            ...p,
            client: sample?.sampledAt
              ? {
                  source: "client",
                  quality: sample.quality,
                  packetLossPct: sample.packetLossPct,
                  jitterMs: sample.jitterMs,
                  rttMs: sample.rttMs,
                  reconnects: sample.clientReconnects,
                  sampledAt: sample.sampledAt.toISOString(),
                }
              : null,
          };
        }),
      },
      quality: this.quality(presence as Presence[], snapshot),
      presence: presence.map((row) => ({
        identity: row.identity,
        name: row.displayName,
        role: row.role,
        joinedAt: row.joinedAt.toISOString(),
        leftAt: row.leftAt?.toISOString() ?? null,
        quality: row.quality,
        reconnects: row.clientReconnects,
      })),
      audit: audit.map((row) => ({
        id: row.id,
        action: row.action,
        actorName: row.actorId ? (actorName.get(row.actorId) ?? "مستخدم") : "النظام",
        actorRole: row.actorRole,
        targetIdentity: row.targetIdentity,
        detail: row.detail,
        createdAt: row.createdAt.toISOString(),
      })),
      connection: connection.map((row) => ({
        id: row.id,
        event: row.action.slice(CONNECTION_EVENT_PREFIX.length),
        identity: row.targetIdentity,
        name: (row.targetIdentity && names.get(row.targetIdentity)) ?? "مشارك",
        role: row.actorRole,
        ...connectionDetail(row.detail),
        createdAt: row.createdAt.toISOString(),
      })),
      incidents: connectionIncidents(presence, audit, endedAt),
      messages: Object.fromEntries(messages.map((m) => [m.kind, m._count._all])),
      diagnostics: {
        roomFingerprint: fingerprint(roomName),
        reconciler: this.health.snapshot(),
      },
    };
  }
}
