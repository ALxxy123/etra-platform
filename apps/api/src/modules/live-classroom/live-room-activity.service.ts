import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma/prisma.service";
import { LivekitService } from "./livekit.service";
import { ROOM_EVENT_TOPIC, type RoomKind, type RoomRole } from "./live-room.config";
import type { ChatMessageDto, TelemetryDto } from "./dto/live-room.dto";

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
    if (!roomName) await db.liveRoomHand.deleteMany({ where: { roomKind: kind, roomRef: ref } });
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
    await this.prisma.liveRoomPresence.deleteMany({
      where: { joinedAt: { lt: new Date(now - Math.max(retentionDays, 90) * day) } },
    });
    await this.prisma.liveRoomAudit.deleteMany({
      where: { createdAt: { lt: new Date(now - 365 * day) } },
    });
  }
}
