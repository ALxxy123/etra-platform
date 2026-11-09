import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { AuthUser } from "@etra/types";
import type { LiveMeeting, LiveMeetingParticipant, Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma/prisma.service";
import { CLASSROOM_TOKEN_TTL, LivekitService, effectiveSources, type PublishScope } from "./livekit.service";
import { LiveHealthService } from "./live-health.service";
import { LiveRoomActivityService, type RoomActor } from "./live-room-activity.service";
import { LiveClassroomService, assertRoomCapacity, lockedRoom } from "./live-classroom.service";
import { PROFILE_SELECT, currentProfile, profileAttributes } from "./participant-profile";
import { SHARE_LINK_LABEL, isShareInvite, shareToken } from "./meeting-share-link";
import {
  MEETING_ROOM_PREFIX,
  guestIdentity,
  guestsEnabled,
  liveLimits,
  userIdentity,
  type RoomRole,
} from "./live-room.config";
import type {
  CreateInviteLinkDto,
  CreateMeetingDto,
  InviteUsersDto,
} from "./dto/live-room.dto";

type Tx = Prisma.TransactionClient;
export type MeetingPrincipal =
  | { type: "user"; user: AuthUser }
  | { type: "guest"; key: string };

const ISSUE_INTERVAL_MS = 10_000;
const EARLY_START_MS = 15 * 60_000;
const MAX_DURATION_MS = 12 * 3_600_000;
const END_GRACE_MS = 10 * 60_000;
const ENTERABLE = new Set(["INVITED", "ADMITTED"]);

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const secret = () => randomBytes(32).toString("base64url");

function sameHash(a: string, b: string) {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/** Closing time of a meeting window: explicit end, or a hard 12-hour cap. */
export function meetingDeadline(meeting: Pick<LiveMeeting, "startsAt" | "endsAt" | "startedAt">) {
  if (meeting.endsAt) return meeting.endsAt.getTime();
  return (meeting.startedAt ?? meeting.startsAt).getTime() + MAX_DURATION_MS;
}

@Injectable()
export class LiveMeetingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly livekit: LivekitService,
    private readonly config: ConfigService,
    private readonly health: LiveHealthService,
    private readonly activity: LiveRoomActivityService,
    private readonly classrooms: LiveClassroomService,
  ) {}

  private requireUser(user: AuthUser) {
    // Same switch, staff/allowlist gate and SFU configuration as classrooms.
    this.classrooms.requireEnabled(user);
  }

  private requireGuests() {
    if (!this.classrooms.enabled() || !guestsEnabled(this.config))
      throw new NotFoundException("دخول الضيوف غير متاح");
    this.livekit.settings();
  }

  private locked<T>(id: string, action: (tx: Tx) => Promise<T>) {
    return lockedRoom(this.prisma, `meeting:${id}`, action);
  }

  private async meeting(id: string, db: PrismaService | Tx = this.prisma) {
    const meeting = await db.liveMeeting.findUnique({
      where: { id },
      include: { host: { select: { id: true, fullName: true } } },
    });
    if (!meeting) throw new NotFoundException("الاجتماع غير موجود");
    return meeting;
  }

  private async seatFor(meetingId: string, principal: MeetingPrincipal, db: PrismaService | Tx) {
    if (principal.type === "user")
      return db.liveMeetingParticipant.findUnique({
        where: { meetingId_userId: { meetingId, userId: principal.user.id } },
      });
    const seat = await db.liveMeetingParticipant.findUnique({ where: { guestKeyHash: sha256(principal.key) } });
    if (!seat || seat.meetingId !== meetingId || !seat.guestKeyHash || !sameHash(seat.guestKeyHash, sha256(principal.key)))
      return null;
    return seat;
  }

  private manages(meeting: LiveMeeting, principal: MeetingPrincipal, seat: LiveMeetingParticipant | null) {
    if (principal.type !== "user") return false;
    return (
      principal.user.role === "ADMIN" ||
      principal.user.id === meeting.hostId ||
      (seat?.role === "COHOST" && ENTERABLE.has(seat.status))
    );
  }

  private role(meeting: LiveMeeting, principal: MeetingPrincipal, seat: LiveMeetingParticipant | null): RoomRole {
    if (principal.type === "guest") return "guest";
    if (principal.user.id === meeting.hostId) return "host";
    if (seat?.role === "COHOST") return "cohost";
    if (principal.user.role === "ADMIN") return "moderator";
    return "participant";
  }

  private scope(meeting: LiveMeeting, role: RoomRole): PublishScope {
    if (role === "host" || role === "cohost" || role === "moderator") return "presenter";
    if (role === "participant" && meeting.participantsCanShare) return "presenter";
    return "voice";
  }

  /** Resolves principal → seat and decides whether they may see/enter at all. */
  private async resolve(principal: MeetingPrincipal, id: string, db: PrismaService | Tx = this.prisma) {
    if (principal.type === "user") this.requireUser(principal.user);
    else this.requireGuests();
    const meeting = await this.meeting(id, db);
    const seat = await this.seatFor(id, principal, db);
    const manager = this.manages(meeting, principal, seat);
    if (!manager && !seat) throw new NotFoundException("الاجتماع غير موجود");
    if (seat?.status === "BLOCKED") throw new ForbiddenException("تم إيقاف وصولك لهذا الاجتماع");
    if (seat?.status === "REJECTED") throw new ForbiddenException("لم يوافق المضيف على دخولك");
    return { meeting, seat, manager, role: this.role(meeting, principal, seat) };
  }

  private requireManager(manager: boolean) {
    if (!manager) throw new ForbiddenException("إدارة الاجتماع للمضيف والإدارة فقط");
  }

  /** Current platform name and photo (see participant-profile.ts). */
  private profile(user: AuthUser, db: PrismaService | Tx = this.prisma) {
    return currentProfile(
      (userId) => db.user.findFirst({ where: { id: userId, deletedAt: null }, select: PROFILE_SELECT }),
      user.id,
      user.fullName,
    );
  }

  private state(meeting: LiveMeeting) {
    if (meeting.status === "SCHEDULED") return "WAITING" as const;
    return meeting.status as "RUNNING" | "ENDED" | "CANCELLED";
  }

  private identity(principal: MeetingPrincipal, seat: LiveMeetingParticipant | null) {
    return principal.type === "user" ? userIdentity(principal.user.id) : guestIdentity(seat!.id);
  }

  async status(principal: MeetingPrincipal, id: string) {
    const { meeting, seat, manager, role } = await this.resolve(principal, id);
    const me =
      principal.type === "user"
        ? await this.profile(principal.user)
        : { name: seat?.guestName ?? "ضيف", avatarUrl: null };
    const myGrant = await this.activity.grantFor(this.prisma, "MEETING", id, this.identity(principal, seat));
    const base = {
      kind: "MEETING" as const,
      me,
      myGrant: myGrant ?? { speak: false, share: false },
      id: meeting.id,
      title: meeting.title,
      description: meeting.description,
      hostName: meeting.host.fullName,
      startAt: meeting.startsAt.toISOString(),
      endAt: meeting.endsAt?.toISOString() ?? null,
      state: this.state(meeting),
      endReason: meeting.endReason,
      canManage: manager,
      canPublish: effectiveSources(this.scope(meeting, role), myGrant).length > 0,
      myRole: role,
      myIdentity: this.identity(principal, seat),
      myStatus: manager ? "ADMITTED" : (seat?.status ?? "INVITED"),
      chatEnabled: meeting.chatEnabled,
      // Only people allowed to enter learn the current room (used to detect rotation).
      roomName: meeting.status === "RUNNING" && this.enterable(manager, seat) ? meeting.roomName : null,
      maxParticipants: meeting.maxParticipants,
      allowGuests: meeting.allowGuests,
      lobbyEnabled: meeting.lobbyEnabled,
      participantsCanShare: meeting.participantsCanShare,
    };
    if (!manager) return base;
    const [seats, invites] = await Promise.all([
      this.prisma.liveMeetingParticipant.findMany({
        where: { meetingId: id },
        include: { user: { select: { fullName: true, email: true } } },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.liveMeetingInvite.findMany({ where: { meetingId: id }, orderBy: { createdAt: "desc" } }),
    ]);
    const key = this.shareKeyOrNull();
    return {
      ...base,
      seats: seats.map((s) => ({
        id: s.id,
        identity: s.userId ? userIdentity(s.userId) : guestIdentity(s.id),
        userId: s.userId,
        name: s.user?.fullName ?? s.guestName ?? "ضيف",
        email: s.user?.email ?? null,
        role: s.role,
        status: s.status,
        guest: !s.userId,
        createdAt: s.createdAt.toISOString(),
      })),
      invites: invites.map((invite) => ({
        id: invite.id,
        label: invite.label,
        allowGuests: invite.allowGuests,
        expiresAt: invite.expiresAt.toISOString(),
        revokedAt: invite.revokedAt?.toISOString() ?? null,
        maxUses: invite.maxUses,
        useCount: invite.useCount,
        createdAt: invite.createdAt.toISOString(),
        active: !invite.revokedAt && invite.expiresAt > new Date() && (invite.maxUses == null || invite.useCount < invite.maxUses),
        // The permanent share link is listed apart; its secret is never in status.
        share: key ? isShareInvite(key, meeting.id, invite) : false,
      })),
    };
  }

  /**
   * Key for share links. A dedicated `LIVE_MEETING_LINK_SECRET` wins; otherwise
   * the LiveKit secret (always present when meetings work). The derivation in
   * meeting-share-link.ts separates it from LiveKit's own use. Rotating the key
   * invalidates every share link — the admin copies a fresh one.
   */
  private shareKeyOrNull() {
    return (
      this.config.get<string>("LIVE_MEETING_LINK_SECRET")?.trim() ||
      this.config.get<string>("LIVEKIT_API_SECRET")?.trim() ||
      null
    );
  }

  private requirePlatformAdmin(user: AuthUser) {
    if (user.role !== "ADMIN") throw new ForbiddenException("رابط الاجتماع العام متاح للإدارة فقط");
  }

  /**
   * Google-Meet-style link: one permanent link per meeting, copyable any time by
   * an administrator, valid until the meeting ends. Whoever opens it gets what
   * any invite link gives — a participant seat or a waiting-room request (and
   * a guest request when guests are allowed) — never host or admin rights.
   */
  async shareLink(user: AuthUser, id: string, options: { reset?: boolean } = {}) {
    this.requirePlatformAdmin(user);
    const key = this.shareKeyOrNull();
    if (!key) throw new ServiceUnavailableException("الاجتماعات غير مهيأة حالياً");
    return this.locked(id, async (tx) => {
      const { meeting } = await this.resolve({ type: "user", user }, id, tx);
      if (meeting.status === "ENDED" || meeting.status === "CANCELLED") throw new ConflictException("انتهى الاجتماع");
      const expiresAt = new Date(meetingDeadline(meeting) + END_GRACE_MS);
      /*
       * The meeting link exists to be sent to anyone — including people with
       * no ETRA account. So the first time it is made for a meeting, guest
       * entry is switched on (when the platform allows guests). Guests still
       * always wait in the lobby for approval. Only the *first* creation does
       * this: once a link has existed, an admin who later turned guests off in
       * the card keeps that choice, even across "new link".
       */
      const everShared = (await tx.liveMeetingInvite.findMany({ where: { meetingId: id } })).some((invite) => isShareInvite(key, id, invite));
      if (!everShared && !meeting.allowGuests && guestsEnabled(this.config)) {
        await tx.liveMeeting.update({ where: { id }, data: { allowGuests: true } });
        meeting.allowGuests = true;
        await this.activity.audit(tx, {
          kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role,
          action: "MEETING_ACCESS_CHANGED", detail: JSON.stringify({ allowGuests: true, reason: "meeting-link" }),
        });
      }
      const allowGuests = meeting.allowGuests && guestsEnabled(this.config);
      const open = await tx.liveMeetingInvite.findMany({ where: { meetingId: id, revokedAt: null }, orderBy: { createdAt: "desc" } });
      let current = open.find((invite) => isShareInvite(key, id, invite));
      if (current && options.reset) {
        await tx.liveMeetingInvite.update({ where: { id: current.id }, data: { revokedAt: new Date() } });
        await this.activity.audit(tx, {
          kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role,
          action: "INVITE_LINK_REVOKED", detail: `invite=${current.id} share=reset`,
        });
        current = undefined;
      }
      if (!current) {
        const inviteId = randomUUID();
        current = await tx.liveMeetingInvite.create({
          data: {
            id: inviteId,
            meetingId: id,
            tokenHash: sha256(shareToken(key, id, inviteId)),
            label: SHARE_LINK_LABEL,
            allowGuests,
            expiresAt,
            maxUses: null,
            createdById: user.id,
          },
        });
        await this.activity.audit(tx, {
          kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role,
          action: "INVITE_LINK_CREATED", detail: `invite=${inviteId} share=true guests=${allowGuests}`,
        });
      } else if (current.expiresAt.getTime() !== expiresAt.getTime() || current.allowGuests !== allowGuests) {
        // Follows the meeting: a late start moves the deadline, a policy change
        // moves guest access. The link text itself never changes.
        current = await tx.liveMeetingInvite.update({ where: { id: current.id }, data: { expiresAt, allowGuests } });
      }
      return {
        inviteId: current.id,
        path: `/meet/join/${shareToken(key, id, current.id)}`,
        allowGuests,
        guestsAvailable: guestsEnabled(this.config),
        lobbyEnabled: meeting.lobbyEnabled,
        expiresAt: expiresAt.toISOString(),
        useCount: current.useCount,
      };
    });
  }

  /** Who may walk in through links, adjustable after creation (admin only). */
  async updateAccess(user: AuthUser, id: string, dto: { allowGuests?: boolean; lobbyEnabled?: boolean }) {
    this.requirePlatformAdmin(user);
    await this.locked(id, async (tx) => {
      const { meeting } = await this.resolve({ type: "user", user }, id, tx);
      if (meeting.status === "ENDED" || meeting.status === "CANCELLED") throw new ConflictException("انتهى الاجتماع");
      if (dto.allowGuests && !guestsEnabled(this.config)) throw new BadRequestException("دخول الضيوف معطّل على مستوى المنصة");
      const data = {
        ...(dto.allowGuests !== undefined ? { allowGuests: dto.allowGuests } : {}),
        ...(dto.lobbyEnabled !== undefined ? { lobbyEnabled: dto.lobbyEnabled } : {}),
      };
      if (!Object.keys(data).length) return;
      await tx.liveMeeting.update({ where: { id }, data });
      // The share link follows the meeting's guest policy immediately.
      const key = this.shareKeyOrNull();
      if (key && dto.allowGuests !== undefined) {
        const open = await tx.liveMeetingInvite.findMany({ where: { meetingId: id, revokedAt: null } });
        const share = open.filter((invite) => isShareInvite(key, id, invite)).map((invite) => invite.id);
        if (share.length) await tx.liveMeetingInvite.updateMany({ where: { id: { in: share } }, data: { allowGuests: dto.allowGuests } });
        // Turning guests off also closes guest access on every other link.
        if (!dto.allowGuests) await tx.liveMeetingInvite.updateMany({ where: { meetingId: id, revokedAt: null }, data: { allowGuests: false } });
      }
      await this.activity.audit(tx, {
        kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role,
        action: "MEETING_ACCESS_CHANGED", detail: JSON.stringify(data),
      });
    });
    return this.status({ type: "user", user }, id);
  }

  private async activeUsers(ids: string[], db: PrismaService | Tx) {
    const unique = [...new Set(ids)];
    const users = await db.user.findMany({
      where: { id: { in: unique }, status: "ACTIVE", deletedAt: null },
      select: { id: true, role: true },
    });
    if (users.length !== unique.length) throw new BadRequestException("بعض الحسابات غير موجودة أو غير نشطة");
    if (users.some((user) => !this.classrooms.allowed(user)))
      throw new BadRequestException("بعض الحسابات خارج قائمة التجربة الخاصة");
    return unique;
  }

  async create(admin: AuthUser, dto: CreateMeetingDto) {
    this.requireUser(admin);
    // Without an explicit host the creator hosts it: the usual case is an
    // admin who just wants to open a room now, not to delegate it.
    const hostId = dto.hostId ?? admin.id;
    if (
      admin.role !== "ADMIN" &&
      !(this.config.get("LIVE_CLASSROOM_ACCESS_MODE") === "staff" &&
        admin.role === "MENTOR" && hostId === admin.id)
    ) throw new ForbiddenException("إنشاء الاجتماعات للإدارة أو المرشد المضيف فقط");
    const startsAt = dto.startsAt ?? new Date();
    if (startsAt.getTime() < Date.now() - 5 * 60_000) throw new BadRequestException("موعد البدء في الماضي");
    if (dto.endsAt && (dto.endsAt <= startsAt || dto.endsAt.getTime() - startsAt.getTime() > MAX_DURATION_MS))
      throw new BadRequestException("موعد الانتهاء يجب أن يكون بعد البدء وبحد أقصى ١٢ ساعة");
    if (dto.allowGuests && !guestsEnabled(this.config))
      throw new BadRequestException("دخول الضيوف معطّل على مستوى المنصة");
    // Unspecified = whatever the platform allows. A link meant for "anyone"
    // must accept someone without an ETRA account; they still always wait in
    // the lobby for the host's approval.
    const allowGuests = dto.allowGuests ?? guestsEnabled(this.config);
    await this.activeUsers([hostId, ...dto.inviteeIds], this.prisma);
    const limits = liveLimits(this.config);
    const meeting = await this.prisma.$transaction(async (tx) => {
      const created = await tx.liveMeeting.create({
        data: {
          title: dto.title,
          description: dto.description || null,
          hostId,
          createdById: admin.id,
          startsAt,
          endsAt: dto.endsAt ?? null,
          allowGuests,
          lobbyEnabled: dto.lobbyEnabled,
          participantsCanShare: dto.participantsCanShare,
          maxParticipants: limits.meetingParticipants,
        },
      });
      const invitees = [...new Set(dto.inviteeIds)].filter((id) => id !== hostId);
      if (invitees.length)
        await tx.liveMeetingParticipant.createMany({
          data: invitees.map((userId) => ({ meetingId: created.id, userId, role: "PARTICIPANT", status: "INVITED" })),
        });
      await this.activity.audit(tx, {
        kind: "MEETING",
        ref: created.id,
        actorId: admin.id,
        actorRole: admin.role,
        action: "MEETING_CREATED",
        detail: `invitees=${invitees.length}`,
      });
      return created;
    });
    return this.status({ type: "user", user: admin }, meeting.id);
  }

  async list(admin: AuthUser, query: { q?: string; status?: string }) {
    this.requireUser(admin);
    if (admin.role !== "ADMIN") throw new ForbiddenException("للإدارة فقط");
    const q = query.q?.trim().slice(0, 80);
    const status = ["SCHEDULED", "RUNNING", "ENDED", "CANCELLED"].includes(query.status ?? "") ? query.status : undefined;
    const rows = await this.prisma.liveMeeting.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(q ? { title: { contains: q, mode: "insensitive" } } : {}),
      },
      include: {
        host: { select: { fullName: true } },
        _count: { select: { participants: true } },
      },
      orderBy: [{ startsAt: "desc" }],
      take: 100,
    });
    return rows.map((m) => ({
      id: m.id,
      title: m.title,
      hostName: m.host.fullName,
      state: this.state(m),
      startAt: m.startsAt.toISOString(),
      endAt: m.endsAt?.toISOString() ?? null,
      startedAt: m.startedAt?.toISOString() ?? null,
      endedAt: m.endedAt?.toISOString() ?? null,
      endReason: m.endReason,
      seats: m._count.participants,
      allowGuests: m.allowGuests,
    }));
  }

  async candidates(admin: AuthUser, q: string) {
    this.requireUser(admin);
    if (admin.role !== "ADMIN") throw new ForbiddenException("للإدارة فقط");
    const term = q.trim().slice(0, 80);
    const ids = (this.config.get<string>("LIVE_CLASSROOM_TEST_USER_IDS") ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    const users = await this.prisma.user.findMany({
      where: {
        status: "ACTIVE",
        deletedAt: null,
        ...(this.config.get("LIVE_CLASSROOM_ACCESS_MODE") === "staff"
          ? { OR: [{ role: { in: ["ADMIN", "MENTOR"] } }, { id: { in: ids } }] }
          : { id: { in: ids } }),
        ...(term
          ? { AND: [{ OR: [{ fullName: { contains: term, mode: "insensitive" } }, { email: { contains: term, mode: "insensitive" } }] }] }
          : {}),
      },
      select: { id: true, fullName: true, email: true, role: true },
      take: 20,
      orderBy: { fullName: "asc" },
    });
    return users;
  }

  async inviteUsers(user: AuthUser, id: string, dto: InviteUsersDto) {
    await this.locked(id, async (tx) => {
      const { meeting, manager } = await this.resolve({ type: "user", user }, id, tx);
      this.requireManager(manager);
      if (meeting.status === "ENDED" || meeting.status === "CANCELLED") throw new ConflictException("انتهى الاجتماع");
      const ids = (await this.activeUsers(dto.userIds, tx)).filter((uid) => uid !== meeting.hostId);
      for (const userId of ids) {
        await tx.liveMeetingParticipant.upsert({
          where: { meetingId_userId: { meetingId: id, userId } },
          create: { meetingId: id, userId, role: dto.role, status: "INVITED" },
          // Re-inviting does not lift a block; that must be an explicit unblock.
          update: { role: dto.role },
        });
      }
      await this.activity.audit(tx, {
        kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role,
        action: "USERS_INVITED", detail: `count=${ids.length} role=${dto.role}`,
      });
    });
    return this.status({ type: "user", user }, id);
  }

  async createLink(user: AuthUser, id: string, dto: CreateInviteLinkDto) {
    const token = secret();
    await this.locked(id, async (tx) => {
      const { meeting, manager } = await this.resolve({ type: "user", user }, id, tx);
      this.requireManager(manager);
      if (meeting.status === "ENDED" || meeting.status === "CANCELLED") throw new ConflictException("انتهى الاجتماع");
      if (dto.allowGuests && (!meeting.allowGuests || !guestsEnabled(this.config)))
        throw new BadRequestException("الضيوف غير مسموح لهم في هذا الاجتماع");
      const active = await tx.liveMeetingInvite.count({ where: { meetingId: id, revokedAt: null, expiresAt: { gt: new Date() } } });
      if (active >= 10) throw new ConflictException("ألغِ رابطاً قديماً قبل إنشاء رابط جديد");
      const expiresAt = new Date(Math.min(Date.now() + dto.expiresInHours * 3_600_000, meetingDeadline(meeting) + END_GRACE_MS));
      const invite = await tx.liveMeetingInvite.create({
        data: {
          meetingId: id,
          tokenHash: sha256(token),
          label: dto.label || null,
          allowGuests: dto.allowGuests,
          expiresAt,
          maxUses: dto.maxUses ?? null,
          createdById: user.id,
        },
      });
      await this.activity.audit(tx, {
        kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role,
        action: "INVITE_LINK_CREATED", detail: `invite=${invite.id} guests=${dto.allowGuests}`,
      });
    });
    // The secret is returned exactly once and never stored or logged.
    return { token, path: `/meet/join/${token}` };
  }

  async revokeLink(user: AuthUser, id: string, inviteId: string) {
    await this.locked(id, async (tx) => {
      const { manager } = await this.resolve({ type: "user", user }, id, tx);
      this.requireManager(manager);
      const result = await tx.liveMeetingInvite.updateMany({
        where: { id: inviteId, meetingId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (!result.count) throw new NotFoundException("الرابط غير موجود أو ملغى");
      await this.activity.audit(tx, {
        kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role,
        action: "INVITE_LINK_REVOKED", detail: `invite=${inviteId}`,
      });
    });
    return this.status({ type: "user", user }, id);
  }

  /**
   * Resolves a link holder's secret to its invite and meeting.
   *
   * An unknown secret gets the one generic message — nothing about whether
   * such a link ever existed. But a secret that *matches* proves the caller
   * holds the real link (256 bits), so they are told the actual reason: the
   * meeting ended, the link was replaced, it expired or it is used up. The
   * generic "invalid or expired" for everything left people who were sent a
   * link — of a meeting the host had since ended — with no idea what to do.
   */
  private async validInvite(tx: Tx | PrismaService, token: string) {
    const invite = await tx.liveMeetingInvite.findUnique({ where: { tokenHash: sha256(token) } });
    if (!invite) throw new NotFoundException("رابط الدعوة غير صالح. تأكد من نسخ الرابط كاملاً.");
    const meeting = await tx.liveMeeting.findUnique({ where: { id: invite.meetingId } });
    if (!meeting) throw new NotFoundException("رابط الدعوة غير صالح. تأكد من نسخ الرابط كاملاً.");
    if (meeting.status === "ENDED")
      throw new GoneException("انتهى هذا الاجتماع. اطلب من المنظّم رابط الاجتماع الجديد.");
    if (meeting.status === "CANCELLED")
      throw new GoneException("أُلغي هذا الاجتماع. اطلب من المنظّم رابطاً جديداً.");
    if (invite.revokedAt)
      throw new GoneException("أُوقف هذا الرابط واستُبدل برابط جديد. اطلب الرابط الجديد من المنظّم.");
    if (invite.expiresAt <= new Date()) throw new GoneException("انتهت صلاحية هذا الرابط. اطلب رابطاً جديداً من المنظّم.");
    if (invite.maxUses != null && invite.useCount >= invite.maxUses)
      throw new GoneException("استُخدم هذا الرابط بالعدد المسموح. اطلب رابطاً جديداً من المنظّم.");
    return { invite, meeting };
  }

  /**
   * What a link holder may know before choosing how to join: the meeting's
   * title and state, and whether a guest (no ETRA account) may ask to enter.
   * Nothing about other participants. Consumes nothing.
   */
  async preview(token: string) {
    const { invite, meeting } = await this.validInvite(this.prisma, token);
    return {
      title: meeting.title,
      state: this.state(meeting),
      startAt: meeting.startsAt.toISOString(),
      guestsAllowed: invite.allowGuests && meeting.allowGuests && guestsEnabled(this.config) && this.classrooms.enabled(),
      lobby: meeting.lobbyEnabled,
    };
  }

  private async consume(tx: Tx, invite: { id: string; maxUses: number | null }) {
    // Atomic under concurrent redemption: the counter can never exceed maxUses.
    const used = await tx.liveMeetingInvite.updateMany({
      where: { id: invite.id, ...(invite.maxUses != null ? { useCount: { lt: invite.maxUses } } : {}) },
      data: { useCount: { increment: 1 } },
    });
    if (!used.count) throw new NotFoundException("رابط الدعوة غير صالح أو منتهي الصلاحية");
  }

  /** A link never grants more than a participant seat (or a lobby request). */
  async redeem(user: AuthUser, token: string) {
    this.requireUser(user);
    const lookup = await this.prisma.liveMeetingInvite.findUnique({ where: { tokenHash: sha256(token) }, select: { meetingId: true } });
    if (!lookup) throw new NotFoundException("رابط الدعوة غير صالح. تأكد من نسخ الرابط كاملاً.");
    return this.locked(lookup.meetingId, async (tx) => {
      const { invite, meeting } = await this.validInvite(tx, token);
      if (user.role === "ADMIN" || user.id === meeting.hostId) return { meetingId: meeting.id, status: "ADMITTED" };
      const seat = await tx.liveMeetingParticipant.findUnique({
        where: { meetingId_userId: { meetingId: meeting.id, userId: user.id } },
      });
      if (seat?.status === "BLOCKED" || seat?.status === "REJECTED")
        throw new ForbiddenException("لا يمكنك الدخول إلى هذا الاجتماع");
      if (seat) return { meetingId: meeting.id, status: seat.status };
      await this.consume(tx, invite);
      const status = meeting.lobbyEnabled ? "PENDING" : "ADMITTED";
      await tx.liveMeetingParticipant.create({
        data: { meetingId: meeting.id, userId: user.id, role: "PARTICIPANT", status, inviteId: invite.id },
      });
      await this.activity.audit(tx, {
        kind: "MEETING", ref: meeting.id, actorId: user.id, actorRole: user.role,
        action: "INVITE_LINK_USED", detail: `invite=${invite.id} status=${status}`,
      });
      if (status === "PENDING" && meeting.roomName && meeting.status === "RUNNING")
        await this.activity.notice(meeting.roomName, `${user.fullName} في غرفة الانتظار.`);
      return { meetingId: meeting.id, status };
    });
  }

  /** Isolated guest flow: always waits for host approval; returns a one-time key. */
  async guestJoin(token: string, displayName: string) {
    this.requireGuests();
    const lookup = await this.prisma.liveMeetingInvite.findUnique({ where: { tokenHash: sha256(token) }, select: { meetingId: true } });
    if (!lookup) throw new NotFoundException("رابط الدعوة غير صالح. تأكد من نسخ الرابط كاملاً.");
    const key = secret();
    const result = await this.locked(lookup.meetingId, async (tx) => {
      const { invite, meeting } = await this.validInvite(tx, token);
      if (!invite.allowGuests || !meeting.allowGuests) throw new ForbiddenException("هذا الرابط يتطلب تسجيل الدخول بحساب إترا");
      const pending = await tx.liveMeetingParticipant.count({ where: { meetingId: meeting.id, status: "PENDING" } });
      if (pending >= 30) throw new HttpException("غرفة الانتظار ممتلئة حالياً", 429);
      await this.consume(tx, invite);
      const seat = await tx.liveMeetingParticipant.create({
        data: {
          meetingId: meeting.id,
          guestName: displayName,
          guestKeyHash: sha256(key),
          role: "GUEST",
          status: "PENDING",
          inviteId: invite.id,
        },
      });
      await this.activity.audit(tx, {
        kind: "MEETING", ref: meeting.id, action: "GUEST_REQUESTED",
        targetIdentity: guestIdentity(seat.id), detail: `invite=${invite.id}`,
      });
      if (meeting.roomName && meeting.status === "RUNNING")
        await this.activity.notice(meeting.roomName, `ضيف (${displayName}) في غرفة الانتظار.`);
      return { meetingId: meeting.id };
    });
    return { ...result, guestKey: key, status: "PENDING" };
  }

  async start(user: AuthUser, id: string) {
    await this.locked(id, async (tx) => {
      const { meeting, manager } = await this.resolve({ type: "user", user }, id, tx);
      this.requireManager(manager);
      if (meeting.status === "RUNNING") return;
      if (meeting.status !== "SCHEDULED") throw new ConflictException("انتهى الاجتماع ولا يمكن إعادة فتحه");
      const now = Date.now();
      if (now < meeting.startsAt.getTime() - EARLY_START_MS)
        throw new ConflictException("يمكن بدء الاجتماع قبل موعده بربع ساعة فقط");
      if (now > meetingDeadline(meeting)) throw new ConflictException("انتهى وقت هذا الاجتماع");
      const limits = liveLimits(this.config);
      await assertRoomCapacity(tx, limits.concurrentRooms);
      const roomName = MEETING_ROOM_PREFIX + randomUUID();
      await this.livekit.create(roomName, meeting.maxParticipants);
      await tx.liveMeeting.update({
        where: { id },
        data: { status: "RUNNING", roomName, startedAt: new Date() },
      });
      await this.activity.audit(tx, { kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role, action: "ROOM_STARTED" });
    });
    return this.status({ type: "user", user }, id);
  }

  private async finish(tx: Tx, meeting: LiveMeeting, reason: string) {
    if (meeting.roomName) await this.livekit.close(meeting.roomName);
    await tx.liveMeeting.update({
      where: { id: meeting.id },
      data: { status: "ENDED", endedAt: new Date(), endReason: reason },
    });
    // Links die with the meeting; seats remain for history.
    await tx.liveMeetingInvite.updateMany({ where: { meetingId: meeting.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.activity.closeRoom(tx, "MEETING", meeting.id);
  }

  async end(user: AuthUser, id: string) {
    await this.locked(id, async (tx) => {
      const { meeting, manager } = await this.resolve({ type: "user", user }, id, tx);
      this.requireManager(manager);
      if (meeting.status === "ENDED" || meeting.status === "CANCELLED") return;
      if (meeting.status === "SCHEDULED") {
        await tx.liveMeeting.update({ where: { id }, data: { status: "CANCELLED", endedAt: new Date(), endReason: "CANCELLED" } });
        await tx.liveMeetingInvite.updateMany({ where: { meetingId: id, revokedAt: null }, data: { revokedAt: new Date() } });
        await this.activity.audit(tx, { kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role, action: "MEETING_CANCELLED" });
        return;
      }
      await this.finish(tx, meeting, user.id === meeting.hostId ? "HOST" : "ADMIN");
      await this.activity.audit(tx, { kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role, action: "ROOM_ENDED" });
    });
    return this.status({ type: "user", user }, id);
  }

  private async rotate(tx: Tx, meeting: LiveMeeting) {
    if (!meeting.roomName) return;
    const roomName = MEETING_ROOM_PREFIX + randomUUID();
    await this.livekit.close(meeting.roomName);
    await this.livekit.create(roomName, meeting.maxParticipants);
    await tx.liveMeeting.update({
      where: { id: meeting.id },
      data: { roomName, retiredRoomNames: { push: meeting.roomName } },
    });
    await tx.liveMeetingParticipant.updateMany({ where: { meetingId: meeting.id }, data: { lastIssuedAt: null } });
    await this.activity.closeRoom(tx, "MEETING", meeting.id, meeting.roomName);
  }

  async decide(user: AuthUser, id: string, seatId: string, decision: "ADMIT" | "REJECT") {
    await this.locked(id, async (tx) => {
      const { manager } = await this.resolve({ type: "user", user }, id, tx);
      this.requireManager(manager);
      const seat = await tx.liveMeetingParticipant.findFirst({ where: { id: seatId, meetingId: id } });
      if (!seat || seat.status !== "PENDING") throw new ConflictException("الطلب غير موجود أو تمت معالجته");
      await tx.liveMeetingParticipant.update({
        where: { id: seatId },
        data: { status: decision === "ADMIT" ? "ADMITTED" : "REJECTED", decidedAt: new Date(), decidedById: user.id },
      });
      await this.activity.audit(tx, {
        kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role,
        action: decision === "ADMIT" ? "JOIN_REQUEST_ADMITTED" : "JOIN_REQUEST_REJECTED",
        targetIdentity: seat.userId ? userIdentity(seat.userId) : guestIdentity(seat.id),
      });
    });
    return this.status({ type: "user", user }, id);
  }

  async block(user: AuthUser, id: string, seatId: string, blocked: boolean) {
    await this.locked(id, async (tx) => {
      const { meeting, manager } = await this.resolve({ type: "user", user }, id, tx);
      this.requireManager(manager);
      const seat = await tx.liveMeetingParticipant.findFirst({ where: { id: seatId, meetingId: id } });
      if (!seat || seat.userId === user.id || seat.userId === meeting.hostId)
        throw new ForbiddenException("لا يمكن إيقاف هذا المشارك");
      if (blocked === (seat.status === "BLOCKED")) return;
      await tx.liveMeetingParticipant.update({
        where: { id: seatId },
        data: { status: blocked ? "BLOCKED" : "ADMITTED", decidedAt: new Date(), decidedById: user.id },
      });
      // Self-hosted LiveKit cannot revoke an issued JWT: blocking retires the room.
      if (blocked && meeting.status === "RUNNING" && seat.lastIssuedAt) await this.rotate(tx, meeting);
      await this.activity.audit(tx, {
        kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role,
        action: blocked ? "PARTICIPANT_BLOCKED" : "PARTICIPANT_UNBLOCKED",
        targetIdentity: seat.userId ? userIdentity(seat.userId) : guestIdentity(seat.id),
      });
    });
    return this.status({ type: "user", user }, id);
  }

  private async running(user: AuthUser, id: string, tx: Tx) {
    const resolved = await this.resolve({ type: "user", user }, id, tx);
    this.requireManager(resolved.manager);
    if (resolved.meeting.status !== "RUNNING" || !resolved.meeting.roomName) throw new ConflictException("الاجتماع غير جارٍ");
    return resolved.meeting as LiveMeeting & { roomName: string };
  }

  async remove(user: AuthUser, id: string, identity: string) {
    await this.locked(id, async (tx) => {
      const meeting = await this.running(user, id, tx);
      if (identity === userIdentity(meeting.hostId) || identity === userIdentity(user.id))
        throw new ForbiddenException("لا يمكن إخراج المضيف أو نفسك");
      await this.livekit.remove(meeting.roomName, identity);
      await this.activity.audit(tx, { kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role, action: "PARTICIPANT_REMOVED", targetIdentity: identity });
    });
    return { removed: identity };
  }

  /**
   * Host/co-host grants a participant or guest the right to speak and/or share
   * the screen, live — beyond what the meeting's policy gives everyone.
   */
  async grant(user: AuthUser, id: string, dto: { identity: string; speak?: boolean; share?: boolean }) {
    return this.locked(id, async (tx) => {
      const { meeting, role: myRole } = await this.resolve({ type: "user", user }, id, tx);
      const running = await this.running(user, id, tx);
      const user_ = /^etra-([0-9a-f-]{36})$/i.exec(dto.identity)?.[1];
      const guest = /^guest-([0-9a-f-]{36})$/i.exec(dto.identity)?.[1];
      if (user_ && user_ === meeting.hostId) throw new BadRequestException("المضيف يملك كل الصلاحيات أصلاً");
      const seat = user_
        ? await tx.liveMeetingParticipant.findUnique({ where: { meetingId_userId: { meetingId: id, userId: user_ } }, include: { user: { select: { fullName: true } } } })
        : guest
          ? await tx.liveMeetingParticipant.findFirst({ where: { id: guest, meetingId: id }, include: { user: { select: { fullName: true } } } })
          : null;
      if (!seat) throw new NotFoundException("المشارك غير موجود في هذا الاجتماع");
      if (!ENTERABLE.has(seat.status)) throw new ConflictException("المشارك لم يُقبل في الاجتماع بعد");
      if (seat.role === "HOST" || seat.role === "COHOST" || seat.role === "MODERATOR" || seat.userId === meeting.hostId)
        throw new BadRequestException("المضيف ومن يدير الاجتماع يملكون الصلاحيات أصلاً");
      const targetRole: RoomRole = seat.role === "GUEST" ? "guest" : "participant";
      const actor: RoomActor = {
        kind: "MEETING",
        ref: id,
        roomName: running.roomName,
        identity: userIdentity(user.id),
        name: user.fullName,
        role: myRole,
        userId: user.id,
        canManage: true,
        chatEnabled: meeting.chatEnabled,
      };
      return this.activity.setGrant(
        tx,
        actor,
        { identity: dto.identity, name: seat.user?.fullName ?? seat.guestName ?? "ضيف", scope: this.scope(meeting, targetRole) },
        { ...(dto.speak !== undefined ? { speak: dto.speak } : {}), ...(dto.share !== undefined ? { share: dto.share } : {}) },
      );
    });
  }

  async mute(user: AuthUser, id: string, identity: string, trackSid: string) {
    await this.locked(id, async (tx) => {
      const meeting = await this.running(user, id, tx);
      await this.livekit.mute(meeting.roomName, identity, trackSid);
      await this.activity.audit(tx, { kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role, action: "TRACK_MUTED", targetIdentity: identity });
    });
    return { muted: trackSid };
  }

  async setChat(user: AuthUser, id: string, enabled: boolean) {
    const roomName = await this.locked(id, async (tx) => {
      const meeting = await this.running(user, id, tx);
      await tx.liveMeeting.update({ where: { id }, data: { chatEnabled: enabled } });
      await this.activity.audit(tx, { kind: "MEETING", ref: id, actorId: user.id, actorRole: user.role, action: enabled ? "CHAT_OPENED" : "CHAT_CLOSED" });
      return meeting.roomName;
    });
    await this.activity.notice(roomName, enabled ? "فتح المضيف المحادثة." : "أغلق المضيف المحادثة.");
    return { chatEnabled: enabled };
  }

  private enterable(manager: boolean, seat: LiveMeetingParticipant | null) {
    return manager || (seat != null && ENTERABLE.has(seat.status));
  }

  async token(principal: MeetingPrincipal, id: string) {
    if (!this.health.healthy())
      throw new ServiceUnavailableException("جارٍ التحقق من خدمة الاجتماعات، أعد المحاولة بعد لحظات");
    return this.locked(id, async (tx) => {
      const { meeting, seat: found, manager, role } = await this.resolve(principal, id, tx);
      if (!this.enterable(manager, found)) throw new ForbiddenException("بانتظار موافقة المضيف على دخولك");
      if (meeting.status !== "RUNNING" || !meeting.roomName) throw new ConflictException("لم يبدأ الاجتماع أو انتهى");
      let seat = found;
      if (!seat && principal.type === "user") {
        // Host/admin get a ledger seat on first entry so reconciliation can re-check them.
        seat = await tx.liveMeetingParticipant.create({
          data: { meetingId: id, userId: principal.user.id, role: role === "host" ? "HOST" : "MODERATOR", status: "ADMITTED" },
        });
      }
      if (seat!.lastIssuedAt && Date.now() - seat!.lastIssuedAt.getTime() < ISSUE_INTERVAL_MS)
        throw new HttpException("انتظر عشر ثوانٍ قبل إعادة الدخول", 429);
      const ttl = Math.min(CLASSROOM_TOKEN_TTL, Math.floor((meetingDeadline(meeting) + END_GRACE_MS - Date.now()) / 1000));
      if (ttl < 1) throw new ConflictException("انتهى وقت الاجتماع");
      const scope = this.scope(meeting, role);
      const identity = principal.type === "user" ? userIdentity(principal.user.id) : guestIdentity(seat!.id);
      const grant = await this.activity.grantFor(tx, "MEETING", id, identity);
      // Guests have no ETRA account: their typed name, and never a photo.
      const profile =
        principal.type === "user"
          ? await this.profile(principal.user, tx)
          : { name: seat!.guestName ?? "ضيف", avatarUrl: null };
      const name = profile.name;
      const result = await this.livekit.token({
        room: meeting.roomName,
        identity,
        name,
        scope,
        grant,
        attributes: { role, kind: "meeting", ...profileAttributes(profile) },
        maxParticipants: meeting.maxParticipants,
        ttl,
      });
      await tx.liveMeetingParticipant.update({
        where: { id: seat!.id },
        data: { lastIssuedAt: new Date(), ...(seat!.status === "INVITED" ? { status: "ADMITTED" } : {}) },
      });
      if (role === "moderator") {
        await this.activity.audit(tx, { kind: "MEETING", ref: id, actorId: seat!.userId, actorRole: "ADMIN", action: "ADMIN_JOINED" });
        await this.activity.notice(meeting.roomName, `انضم ${name} من إدارة إترا إلى الاجتماع.`);
      }
      return { ...result, roomName: meeting.roomName, canPublish: result.sources.length > 0, role };
    });
  }

  async actor(principal: MeetingPrincipal, id: string): Promise<RoomActor> {
    const { meeting, seat, manager, role } = await this.resolve(principal, id);
    if (!this.enterable(manager, seat)) throw new ForbiddenException("بانتظار موافقة المضيف على دخولك");
    if (meeting.status !== "RUNNING" || !meeting.roomName) throw new ConflictException("الاجتماع غير جارٍ");
    return {
      kind: "MEETING",
      ref: id,
      roomName: meeting.roomName,
      identity: this.identity(principal, seat),
      name: principal.type === "user" ? principal.user.fullName : seat?.guestName ?? "ضيف",
      role,
      userId: principal.type === "user" ? principal.user.id : null,
      canManage: manager,
      chatEnabled: meeting.chatEnabled,
    };
  }

  /** Re-verifies seats that received tokens and the SFU's view of each running meeting. */
  async reconcileRooms() {
    const rows = await this.prisma.liveMeeting.findMany({ where: { status: "RUNNING" }, select: { id: true } });
    for (const row of rows) {
      await this.locked(row.id, async (tx) => {
        const meeting = await tx.liveMeeting.findUnique({ where: { id: row.id } });
        if (!meeting || meeting.status !== "RUNNING" || !meeting.roomName) return;
        if (Date.now() > meetingDeadline(meeting) + END_GRACE_MS) {
          await this.finish(tx, meeting, "SCHEDULE");
          await this.activity.audit(tx, { kind: "MEETING", ref: meeting.id, action: "ROOM_ENDED_BY_SYSTEM", detail: "SCHEDULE" });
          return;
        }
        const grants = await this.activity.grants(tx, "MEETING", meeting.id);
        const seats = await tx.liveMeetingParticipant.findMany({
          where: { meetingId: meeting.id },
          include: { user: { select: { id: true, role: true, status: true, deletedAt: true } } },
        });
        const permissions = new Map<string, boolean>();
        const roles = new Map<string, RoomRole>();
        let revoked = false;
        for (const seat of seats) {
          const identity = seat.userId ? userIdentity(seat.userId) : guestIdentity(seat.id);
          const user = seat.user;
          const userOk = !seat.userId || (user?.status === "ACTIVE" && !user.deletedAt && this.classrooms.allowed(user));
          const roleOk =
            seat.role !== "MODERATOR" || user?.role === "ADMIN";
          const hostOk = seat.role !== "HOST" || seat.userId === meeting.hostId;
          const guestOk = seat.userId || guestsEnabled(this.config);
          const valid = ENTERABLE.has(seat.status) && userOk && roleOk && hostOk && guestOk;
          if (!valid) {
            if (seat.lastIssuedAt) revoked = true;
            continue;
          }
          const role: RoomRole =
            seat.role === "HOST" ? "host" : seat.role === "COHOST" ? "cohost" : seat.role === "MODERATOR" ? "moderator" : seat.role === "GUEST" ? "guest" : "participant";
          // Policy default widened by any live grant: what the SFU must show.
          permissions.set(identity, effectiveSources(this.scope(meeting, role), grants.get(identity)).length > 0);
          roles.set(identity, role);
        }
        const participants = await this.livekit.participants(meeting.roomName);
        this.health.observe(meeting.roomName, participants);
        if (
          revoked ||
          participants.some((p) => !permissions.has(p.identity) || p.permission?.canPublish !== permissions.get(p.identity))
        ) {
          await this.rotate(tx, meeting);
          await this.activity.audit(tx, { kind: "MEETING", ref: meeting.id, action: "ROOM_ROTATED_BY_SYSTEM" });
          return;
        }
        await this.activity.syncPresence(tx, "MEETING", meeting.id, meeting.roomName, participants, roles);
      });
    }
  }

  /** Scheduled meetings that were never started expire instead of lingering. */
  async expireStale() {
    const rows = await this.prisma.liveMeeting.findMany({
      where: { status: "SCHEDULED", startsAt: { lt: new Date(Date.now() - 24 * 3_600_000) } },
      take: 100,
    });
    for (const meeting of rows) {
      if (Date.now() <= meetingDeadline(meeting)) continue;
      await this.locked(meeting.id, async (tx) => {
        await tx.liveMeeting.updateMany({
          where: { id: meeting.id, status: "SCHEDULED" },
          data: { status: "ENDED", endedAt: new Date(), endReason: "NOT_STARTED" },
        });
        await tx.liveMeetingInvite.updateMany({ where: { meetingId: meeting.id, revokedAt: null }, data: { revokedAt: new Date() } });
      });
    }
  }
}
