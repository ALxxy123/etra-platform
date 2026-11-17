import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma/prisma.service";
import { LivekitService, effectiveSources, type PublishGrant, type PublishScope } from "./livekit.service";
import { ROOM_EVENT_TOPIC, type RoomKind, type RoomRole } from "./live-room.config";
import type { ChatMessageDto, ConnectionEventDto, CreatePollDto, TelemetryDto } from "./dto/live-room.dto";

const POLL_HISTORY = 20;

type PollRow = {
  id: string;
  question: string;
  options: string[];
  status: string;
  createdByName: string;
  createdAt: Date;
  closedAt: Date | null;
};

/** Counts only: who voted for what is never sent to anyone. */
function pollView(row: PollRow, votes: { voterKey: string; option: number }[], viewer?: string) {
  const counts = row.options.map((_, index) => votes.filter((v) => v.option === index).length);
  const mine = viewer ? votes.find((v) => v.voterKey === viewer) : undefined;
  return {
    id: row.id,
    question: row.question,
    options: row.options,
    status: row.status as "OPEN" | "CLOSED",
    createdByName: row.createdByName,
    createdAt: row.createdAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
    counts,
    total: votes.length,
    ...(viewer !== undefined ? { myVote: mine ? mine.option : null } : {}),
  };
}

/** Who is acting in which room, as decided by the owning (classroom/meeting) policy. */
export type RoomActor = {
  kind: RoomKind;
  ref: string;
  roomName: string;
  identity: string;
  name: string;
  role: RoomRole;
  userId: string | null;
  canManage: boolean;
  chatEnabled: boolean;
};

export type SfuParticipant = Awaited<ReturnType<LivekitService["participants"]>>[number];

type Db = PrismaService | Prisma.TransactionClient;

const CHAT_HISTORY = 100;
const CHAT_MIN_GAP_MS = 1_500;
const CHAT_PER_MINUTE = 20;
const TELEMETRY_MIN_GAP_MS = 20_000;
const PRESENCE_TOUCH_MS = 60_000;
/** Connection events are diagnostic: bounded per participant so a flapping client cannot flood the audit. */
const CONNECTION_EVENT_WINDOW_MS = 10 * 60_000;
const CONNECTION_EVENTS_PER_WINDOW = 24;
export const CONNECTION_EVENT_PREFIX = "CLIENT_";

function messageView(row: {
  id: string;
  authorKey: string;
  authorName: string;
  authorRole: string;
  kind: string;
  body: string;
  answeredAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    authorKey: row.authorKey,
    authorName: row.authorName,
    authorRole: row.authorRole,
    kind: row.kind,
    body: row.body,
    answeredAt: row.answeredAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class LiveRoomActivityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly livekit: LivekitService,
  ) {}

  /** Append-only audit. Callers pass identifiers, never tokens/links/secrets. */
  async audit(
    db: Db,
    entry: {
      kind: RoomKind;
      ref: string;
      actorId?: string | null;
      actorRole?: string | null;
      action: string;
      targetIdentity?: string | null;
      detail?: string | null;
    },
  ) {
    await db.liveRoomAudit.create({
      data: {
        roomKind: entry.kind,
        roomRef: entry.ref,
        actorId: entry.actorId ?? null,
        actorRole: entry.actorRole ?? null,
        action: entry.action,
        targetIdentity: entry.targetIdentity ?? null,
        detail: entry.detail?.slice(0, 300) ?? null,
      },
    });
  }

  /**
   * Mirrors the SFU participant list into presence rows. Writes happen only on
   * join/leave and at most once a minute per connected participant.
   */
  async syncPresence(
    db: Db,
    kind: RoomKind,
    ref: string,
    roomName: string,
    participants: SfuParticipant[],
    roles: Map<string, RoomRole>,
  ) {
    const now = new Date();
    const open = await db.liveRoomPresence.findMany({
      where: { roomName, leftAt: null },
      select: { id: true, participantSid: true, lastSeenAt: true },
    });
    const bySid = new Map(open.map((row) => [row.participantSid, row]));
    const present = new Set<string>();
    for (const participant of participants) {
      present.add(participant.sid);
      const row = bySid.get(participant.sid);
      if (!row) {
        const joinedMs = Number(participant.joinedAtMs || 0n) || Number(participant.joinedAt || 0n) * 1000;
        await db.liveRoomPresence.upsert({
          where: { roomName_participantSid: { roomName, participantSid: participant.sid } },
          create: {
            roomKind: kind,
            roomRef: ref,
            roomName,
            identity: participant.identity.slice(0, 80),
            participantSid: participant.sid.slice(0, 64),
            displayName: (participant.name || "مشارك").slice(0, 80),
            role: roles.get(participant.identity) ?? "participant",
            joinedAt: joinedMs ? new Date(joinedMs) : now,
            lastSeenAt: now,
          },
          update: { lastSeenAt: now, leftAt: null },
        });
      } else if (now.getTime() - row.lastSeenAt.getTime() > PRESENCE_TOUCH_MS) {
        await db.liveRoomPresence.update({ where: { id: row.id }, data: { lastSeenAt: now } });
      }
    }
    const gone = open.filter((row) => !present.has(row.participantSid)).map((row) => row.id);
    if (gone.length)
      await db.liveRoomPresence.updateMany({ where: { id: { in: gone } }, data: { leftAt: now } });
  }

  /** Room retired/ended: close open presence and clear raised hands. */
  async closeRoom(db: Db, kind: RoomKind, ref: string, roomName?: string | null) {
    const now = new Date();
    await db.liveRoomPresence.updateMany({
      where: { roomKind: kind, roomRef: ref, leftAt: null, ...(roomName ? { roomName } : {}) },
      data: { leftAt: now },
    });
    if (!roomName) {
      // The room ended: hands and grants go; open polls are closed for the record.
      await db.liveRoomHand.deleteMany({ where: { roomKind: kind, roomRef: ref } });
      await db.liveRoomGrant.deleteMany({ where: { roomKind: kind, roomRef: ref } });
      await db.liveRoomPoll.updateMany({ where: { roomKind: kind, roomRef: ref, status: "OPEN" }, data: { status: "CLOSED", closedAt: now } });
    }
  }

  // ── Host grants (speak / share screen beyond the role) ──────────────────────

  async grants(db: Db, kind: RoomKind, ref: string) {
    const rows = await db.liveRoomGrant.findMany({ where: { roomKind: kind, roomRef: ref } });
    return new Map(rows.map((row) => [row.identity, { speak: row.speak, share: row.share } satisfies PublishGrant]));
  }

  async grantFor(db: Db, kind: RoomKind, ref: string, identity: string): Promise<PublishGrant | null> {
    const row = await db.liveRoomGrant.findUnique({ where: { roomKind_roomRef_identity: { roomKind: kind, roomRef: ref, identity } } });
    return row ? { speak: row.speak, share: row.share } : null;
  }

  /**
   * Grants or withdraws publishing for one participant, live. The caller (the
   * room's own policy) has already checked who may grant and who may receive,
   * and passes the target's role scope. Must run inside the room lock: the
   * reconciler compares SFU permissions with exactly this state, and a grant
   * seen half-applied would look like tampering and rotate the room.
   */
  async setGrant(
    db: Db,
    actor: RoomActor,
    target: { identity: string; name: string; scope: PublishScope },
    patch: Partial<PublishGrant>,
  ) {
    if (!actor.canManage) throw new ForbiddenException("منح الصلاحيات للمضيف فقط");
    const key = { roomKind: actor.kind, roomRef: actor.ref, identity: target.identity };
    const current = (await this.grantFor(db, actor.kind, actor.ref, target.identity)) ?? { speak: false, share: false };
    const next: PublishGrant = { speak: patch.speak ?? current.speak, share: patch.share ?? current.share };
    // Withdrawing "speak" from someone who may share would leave share
    // without a microphone; sharing implies being heard.
    if (patch.speak === false && next.share && patch.share === undefined) next.share = false;
    if (next.speak || next.share) {
      await db.liveRoomGrant.upsert({
        where: { roomKind_roomRef_identity: key },
        create: { ...key, ...next, grantedById: actor.userId },
        update: { ...next, grantedById: actor.userId },
      });
    } else {
      await db.liveRoomGrant.deleteMany({ where: key });
    }
    const sources = effectiveSources(target.scope, next);
    await this.livekit.updatePublishing(actor.roomName, target.identity, sources);
    await this.audit(db, {
      kind: actor.kind,
      ref: actor.ref,
      actorId: actor.userId,
      actorRole: actor.role,
      action: "PARTICIPANT_GRANT",
      targetIdentity: target.identity,
      detail: JSON.stringify(next),
    });
    await this.livekit.broadcast(actor.roomName, ROOM_EVENT_TOPIC, {
      type: "grant",
      identity: target.identity,
      name: target.name,
      speak: next.speak,
      share: next.share,
      by: actor.name,
    });
    return { identity: target.identity, ...next };
  }

  // ── Polls ───────────────────────────────────────────────────────────────────

  private async pollWithVotes(id: string, actor: RoomActor) {
    const poll = await this.prisma.liveRoomPoll.findFirst({
      where: { id, roomKind: actor.kind, roomRef: actor.ref },
      include: { votes: { select: { voterKey: true, option: true } } },
    });
    if (!poll) throw new NotFoundException("التصويت غير موجود");
    return poll;
  }

  async polls(actor: RoomActor) {
    const rows = await this.prisma.liveRoomPoll.findMany({
      where: { roomKind: actor.kind, roomRef: actor.ref },
      orderBy: { createdAt: "desc" },
      take: POLL_HISTORY,
      include: { votes: { select: { voterKey: true, option: true } } },
    });
    return rows.reverse().map((row) => pollView(row, row.votes, actor.identity));
  }

  /** One open poll at a time: a new one closes the previous. */
  async createPoll(actor: RoomActor, dto: CreatePollDto) {
    if (!actor.canManage) throw new ForbiddenException("إنشاء التصويت للمضيف فقط");
    const now = new Date();
    const previous = await this.prisma.liveRoomPoll.findMany({
      where: { roomKind: actor.kind, roomRef: actor.ref, status: "OPEN" },
      select: { id: true },
    });
    if (previous.length)
      await this.prisma.liveRoomPoll.updateMany({ where: { id: { in: previous.map((p) => p.id) } }, data: { status: "CLOSED", closedAt: now } });
    const row = await this.prisma.liveRoomPoll.create({
      data: {
        roomKind: actor.kind,
        roomRef: actor.ref,
        question: dto.question,
        options: dto.options,
        createdByKey: actor.identity,
        createdByName: actor.name.slice(0, 80),
      },
    });
    await this.audit(this.prisma, {
      kind: actor.kind, ref: actor.ref, actorId: actor.userId, actorRole: actor.role,
      action: "POLL_CREATED", detail: row.id,
    });
    for (const closed of previous) await this.broadcastPoll(actor, closed.id);
    const poll = pollView(row, []);
    await this.livekit.broadcast(actor.roomName, ROOM_EVENT_TOPIC, { type: "poll", poll });
    return pollView(row, [], actor.identity);
  }

  private async broadcastPoll(actor: RoomActor, id: string) {
    const poll = await this.pollWithVotes(id, actor);
    await this.livekit.broadcast(actor.roomName, ROOM_EVENT_TOPIC, { type: "poll", poll: pollView(poll, poll.votes) });
  }

  /** Anyone in the room may vote once; changing the answer is allowed while open. */
  async vote(actor: RoomActor, id: string, option: number) {
    const poll = await this.pollWithVotes(id, actor);
    if (poll.status !== "OPEN") throw new ConflictException("انتهى هذا التصويت");
    if (option < 0 || option >= poll.options.length) throw new ConflictException("خيار غير موجود");
    await this.prisma.liveRoomPollVote.upsert({
      where: { pollId_voterKey: { pollId: id, voterKey: actor.identity } },
      create: { pollId: id, voterKey: actor.identity, option },
      update: { option },
    });
    const fresh = await this.pollWithVotes(id, actor);
    await this.livekit.broadcast(actor.roomName, ROOM_EVENT_TOPIC, { type: "poll", poll: pollView(fresh, fresh.votes) });
    return pollView(fresh, fresh.votes, actor.identity);
  }

  async closePoll(actor: RoomActor, id: string) {
    if (!actor.canManage) throw new ForbiddenException("إنهاء التصويت للمضيف فقط");
    const poll = await this.pollWithVotes(id, actor);
    if (poll.status === "OPEN")
      await this.prisma.liveRoomPoll.update({ where: { id }, data: { status: "CLOSED", closedAt: new Date() } });
    await this.audit(this.prisma, {
      kind: actor.kind, ref: actor.ref, actorId: actor.userId, actorRole: actor.role,
      action: "POLL_CLOSED", detail: id,
    });
    const fresh = await this.pollWithVotes(id, actor);
    await this.livekit.broadcast(actor.roomName, ROOM_EVENT_TOPIC, { type: "poll", poll: pollView(fresh, fresh.votes) });
    return pollView(fresh, fresh.votes, actor.identity);
  }

  async history(actor: RoomActor) {
    const [messages, hands] = await Promise.all([
      this.prisma.liveRoomMessage.findMany({
        where: { roomKind: actor.kind, roomRef: actor.ref, deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: CHAT_HISTORY,
      }),
      this.prisma.liveRoomHand.findMany({
        where: { roomKind: actor.kind, roomRef: actor.ref },
        orderBy: { raisedAt: "asc" },
      }),
    ]);
    return {
      chatEnabled: actor.chatEnabled,
      messages: messages.reverse().map(messageView),
      hands: hands.map((hand) => ({
        identity: hand.identity,
        name: hand.name,
        raisedAt: hand.raisedAt.toISOString(),
      })),
    };
  }

  async post(actor: RoomActor, dto: ChatMessageDto) {
    if (!actor.chatEnabled && !actor.canManage)
      throw new ForbiddenException("المحادثة مغلقة من المضيف حالياً");
    if (dto.kind === "ANNOUNCEMENT" && !actor.canManage)
      throw new ForbiddenException("الإعلانات للمضيف فقط");
    const since = new Date(Date.now() - 60_000);
    const recent = await this.prisma.liveRoomMessage.findMany({
      where: { roomKind: actor.kind, roomRef: actor.ref, authorKey: actor.identity, createdAt: { gte: since } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
      take: CHAT_PER_MINUTE,
    });
    if (
      recent.length >= CHAT_PER_MINUTE ||
      (recent[0] && Date.now() - recent[0].createdAt.getTime() < CHAT_MIN_GAP_MS)
    )
      throw new HttpException("أرسلت رسائل كثيرة بسرعة. انتظر لحظة.", 429);
    const row = await this.prisma.liveRoomMessage.create({
      data: {
        roomKind: actor.kind,
        roomRef: actor.ref,
        authorKey: actor.identity,
        authorName: actor.name.slice(0, 80),
        authorRole: actor.role,
        kind: dto.kind,
        body: dto.body,
      },
    });
    const message = messageView(row);
    await this.livekit.broadcast(actor.roomName, ROOM_EVENT_TOPIC, { type: "chat", message });
    return message;
  }

  private async ownMessage(actor: RoomActor, id: string) {
    const row = await this.prisma.liveRoomMessage.findFirst({
      where: { id, roomKind: actor.kind, roomRef: actor.ref, deletedAt: null },
    });
    if (!row) throw new NotFoundException("الرسالة غير موجودة");
    return row;
  }

  async deleteMessage(actor: RoomActor, id: string) {
    if (!actor.canManage) throw new ForbiddenException("الحذف للمضيف فقط");
    await this.ownMessage(actor, id);
    await this.prisma.liveRoomMessage.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit(this.prisma, {
      kind: actor.kind,
      ref: actor.ref,
      actorId: actor.userId,
      actorRole: actor.role,
      action: "CHAT_MESSAGE_DELETED",
      detail: id,
    });
    await this.livekit.broadcast(actor.roomName, ROOM_EVENT_TOPIC, { type: "chat-delete", id });
    return { id };
  }

  async markAnswered(actor: RoomActor, id: string) {
    if (!actor.canManage) throw new ForbiddenException("للمضيف فقط");
    const row = await this.ownMessage(actor, id);
    if (row.kind !== "QUESTION") throw new ConflictException("ليست سؤالاً");
    const updated = await this.prisma.liveRoomMessage.update({
      where: { id },
      data: { answeredAt: row.answeredAt ? null : new Date() },
    });
    const message = messageView(updated);
    await this.livekit.broadcast(actor.roomName, ROOM_EVENT_TOPIC, { type: "chat-update", message });
    return message;
  }

  async setHand(actor: RoomActor, raised: boolean, identity = actor.identity) {
    if (identity !== actor.identity && (!actor.canManage || raised))
      throw new ForbiddenException("يمكن للمضيف خفض الأيدي فقط");
    const key = { roomKind: actor.kind, roomRef: actor.ref, identity };
    if (raised) {
      await this.prisma.liveRoomHand.upsert({
        where: { roomKind_roomRef_identity: key },
        create: { ...key, name: actor.name.slice(0, 80) },
        update: {},
      });
    } else {
      await this.prisma.liveRoomHand.deleteMany({ where: key });
    }
    await this.livekit.broadcast(actor.roomName, ROOM_EVENT_TOPIC, {
      type: "hand",
      identity,
      name: identity === actor.identity ? actor.name : null,
      raised,
    });
    return { identity, raised };
  }

  async telemetry(actor: RoomActor, sample: TelemetryDto) {
    const row = await this.prisma.liveRoomPresence.findFirst({
      where: { roomName: actor.roomName, identity: actor.identity, leftAt: null },
      orderBy: { joinedAt: "desc" },
      select: { id: true, sampledAt: true },
    });
    // Presence appears after the next SFU sync; an early sample is dropped, not stored.
    if (!row) return { accepted: false };
    if (row.sampledAt && Date.now() - row.sampledAt.getTime() < TELEMETRY_MIN_GAP_MS)
      return { accepted: false };
    await this.prisma.liveRoomPresence.update({
      where: { id: row.id },
      data: {
        quality: sample.quality,
        packetLossPct: sample.packetLossPct ?? null,
        jitterMs: sample.jitterMs ?? null,
        rttMs: sample.rttMs ?? null,
        clientReconnects: sample.reconnects,
        sampledAt: new Date(),
      },
    });
    return { accepted: true };
  }

  /**
   * A browser reports its own connection lifecycle (lost / back / gave up /
   * re-admitted). Stored in the room audit as CLIENT_* rows so an admin can tell
   * a network drop on the participants' side from a platform action.
   */
  async connectionEvent(actor: RoomActor, event: ConnectionEventDto) {
    const since = new Date(Date.now() - CONNECTION_EVENT_WINDOW_MS);
    const recent = await this.prisma.liveRoomAudit.count({
      where: {
        roomKind: actor.kind,
        roomRef: actor.ref,
        targetIdentity: actor.identity,
        action: { startsWith: CONNECTION_EVENT_PREFIX },
        createdAt: { gte: since },
      },
    });
    if (recent >= CONNECTION_EVENTS_PER_WINDOW) return { accepted: false };
    const detail: Record<string, unknown> = {};
    if (event.reason) detail.reason = event.reason;
    if (event.downMs !== undefined) detail.downMs = event.downMs;
    if (event.online !== undefined) detail.online = event.online;
    await this.audit(this.prisma, {
      kind: actor.kind,
      ref: actor.ref,
      actorId: actor.userId,
      actorRole: actor.role,
      action: CONNECTION_EVENT_PREFIX + event.event.toUpperCase(),
      targetIdentity: actor.identity,
      detail: Object.keys(detail).length ? JSON.stringify(detail) : null,
    });
    return { accepted: true };
  }

  async notice(roomName: string, text: string) {
    await this.livekit.broadcast(roomName, ROOM_EVENT_TOPIC, { type: "notice", text });
  }

  /** Bounded retention, run hourly by the reconciler. */
  async purge(retentionDays: number) {
    const day = 86_400_000;
    const now = Date.now();
    await this.prisma.liveRoomMessage.deleteMany({
      where: { createdAt: { lt: new Date(now - retentionDays * day) } },
    });
    // Polls follow chat retention; their votes cascade.
    await this.prisma.liveRoomPoll.deleteMany({
      where: { createdAt: { lt: new Date(now - retentionDays * day) } },
    });
    await this.prisma.liveRoomPresence.deleteMany({
      where: { joinedAt: { lt: new Date(now - Math.max(retentionDays, 90) * day) } },
    });
    await this.prisma.liveRoomAudit.deleteMany({
      where: { createdAt: { lt: new Date(now - 365 * day) } },
    });
  }
}
