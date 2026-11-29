import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { AuthUser } from "@etra/types";
import type { LiveClassroom, Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma/prisma.service";
import { SessionAccessService } from "../sessions/session-access.service";
import { isSessionJoinable } from "../courses/bootcamp-status";
import { CLASSROOM_TOKEN_TTL, LivekitService, effectiveSources, type PublishScope } from "./livekit.service";
import { LiveHealthService } from "./live-health.service";
import { LiveRecordingService } from "./live-recording.service";
import { LiveRoomActivityService, type RoomActor } from "./live-room-activity.service";
import { PROFILE_SELECT, currentProfile, profileAttributes } from "./participant-profile";
import {
  CLASSROOM_ROOM_PREFIX,
  liveLimits,
  userIdentity,
  type RoomRole,
} from "./live-room.config";

export { CLASSROOM_ROOM_PREFIX } from "./live-room.config";
export const CLASSROOM_RECONCILE_MS = 5_000;
export const CLASSROOM_ISSUE_INTERVAL_MS = 10_000;
// LiveKit's ParticipantInfo.Kind.EGRESS (assigned by the SFU, never by a user token).
const EGRESS_PARTICIPANT_KIND = 2;

type Tx = Prisma.TransactionClient;

/** Serialize all lifecycle/token/moderation work on one room across API workers. */
export function lockedRoom<T>(
  prisma: PrismaService,
  key: string,
  action: (tx: Tx) => Promise<T>,
) {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
      return action(tx);
    },
    { timeout: 20_000, maxWait: 5_000 },
  );
}

/** Count of running rooms of both kinds, under a global capacity lock. */
export async function assertRoomCapacity(tx: Tx, limit: number) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"live:capacity"}))`;
  // Sequential: one interactive transaction is one connection (no concurrent queries).
  const classrooms = await tx.liveClassroom.count({ where: { state: "RUNNING" } });
  const meetings = await tx.liveMeeting.count({ where: { status: "RUNNING" } });
  if (classrooms + meetings >= limit)
    throw new ConflictException(
      "بلغت المنصة الحد الأقصى للغرف المباشرة المتزامنة. أعد المحاولة بعد انتهاء غرفة أخرى.",
    );
}

@Injectable()
export class LiveClassroomService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SessionAccessService,
    private readonly livekit: LivekitService,
    private readonly config: ConfigService,
    private readonly health: LiveHealthService,
    private readonly activity: LiveRoomActivityService,
    @Optional() private readonly recordings?: LiveRecordingService,
  ) {}

  enabled() {
    return (
      this.config.get("LIVE_CLASSROOM_ENABLED") === "true" &&
      this.config.get("SCHEDULER_ENABLED") !== "false"
    );
  }

  allowed(user: Pick<AuthUser, "id" | "role">) {
    if (
      this.config.get("LIVE_CLASSROOM_ACCESS_MODE") === "staff" &&
      (user.role === "ADMIN" || user.role === "MENTOR")
    ) return true;
    return (this.config.get<string>("LIVE_CLASSROOM_TEST_USER_IDS") ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean)
      .includes(user.id);
  }

  /**
   * The classroom gate. Staff and private testers pass `allowed()`. A student's
   * authorization is the session itself: the mentor chose ETRA_LIVE delivery for this
   * bootcamp session, and `SessionAccessService` proves participation and current
   * enrollment (re-checked by the reconciler every few seconds). Requiring a student
   * UUID allowlist as well let a mentor start a real bootcamp classroom that every
   * enrolled student was refused (404) — the 22 Nov 2026 incident.
   */
  classroomAllowed(user: Pick<AuthUser, "id" | "role">, session: { delivery: string }) {
    return this.allowed(user) || (user.role === "STUDENT" && session.delivery === "ETRA_LIVE");
  }

  availability(user: AuthUser) {
    const enabled = this.enabled() && this.allowed(user);
    return { enabled, meetings: enabled, admin: enabled && user.role === "ADMIN" };
  }

  requireEnabled(user: AuthUser) {
    if (!this.availability(user).enabled)
      throw new NotFoundException("الفصل المباشر غير متاح");
    this.livekit.settings();
  }

  private canManage(user: AuthUser, mentorId: string) {
    return user.role === "ADMIN" || (user.role === "MENTOR" && user.id === mentorId);
  }

  private role(user: AuthUser, mentorId: string): RoomRole {
    if (user.id === mentorId) return "host";
    if (user.role === "ADMIN") return "moderator";
    return "student";
  }

  private scope(role: RoomRole): PublishScope {
    // Students are subscribe-only. Changing this needs an explicit classroom policy.
    return role === "student" ? "none" : "presenter";
  }

  private async session(user: AuthUser, id: string, manage = false, tx?: Tx) {
    // Master switch first; non-students outside the gate learn nothing about the session.
    if (!this.enabled() || (user.role !== "STUDENT" && !this.allowed(user)))
      throw new NotFoundException("الفصل المباشر غير متاح");
    this.livekit.settings();
    const session = manage
      ? await this.access.ensureCanManage(user, id, tx)
      : await this.access.ensureCanView(user, id, new Date(), tx);
    if (!this.classroomAllowed(user, session))
      throw new NotFoundException("الفصل المباشر غير متاح");
    if (!session.courseId)
      throw new ForbiddenException("التجربة الخاصة متاحة لجلسات المعسكرات فقط");
    return session;
  }

  private open(session: { status: string; startAt: Date; endAt: Date }) {
    if (session.status !== "SCHEDULED" || !isSessionJoinable(session)) {
      throw new ConflictException("الفصل متاح من ربع ساعة قبل الموعد وحتى نهاية الجلسة");
    }
  }

  private locked<T>(id: string, action: (tx: Tx) => Promise<T>) {
    return lockedRoom(this.prisma, `classroom:${id}`, action);
  }

  private publicState(
    session: { status: string; endAt: Date },
    classroom: LiveClassroom | null,
  ) {
    if (session.status === "CANCELLED") return "CANCELLED" as const;
    if (classroom?.state === "ENDED") return "ENDED" as const;
    if (session.status !== "SCHEDULED" || session.endAt <= new Date()) return "ENDED" as const;
    return (classroom?.state as "RUNNING" | undefined) ?? ("WAITING" as const);
  }

  async status(user: AuthUser, id: string) {
    const session = await this.session(user, id);
    const classroom = await this.prisma.liveClassroom.findUnique({ where: { sessionId: id } });
    const canManage = this.canManage(user, session.mentorId);
    if (classroom?.blockedUserIds.includes(user.id))
      throw new ForbiddenException("تم إيقاف وصولك لهذا الفصل");
    const role = this.role(user, session.mentorId);
    const me = await currentProfile(
      (userId) => this.prisma.user.findFirst({ where: { id: userId, deletedAt: null }, select: PROFILE_SELECT }),
      user.id,
      user.fullName,
    );
    const myGrant = role === "student" ? await this.activity.grantFor(this.prisma, "CLASSROOM", id, userIdentity(user.id)) : null;
    const state = this.publicState(session, classroom);
    const recording = this.recordings && session.delivery === "ETRA_LIVE"
      ? await this.recordings.status(id, canManage, state === "ENDED")
      : undefined;
    return {
      kind: "CLASSROOM" as const,
      me,
      myGrant: myGrant ?? { speak: false, share: false },
      title: session.title,
      courseId: session.courseId,
      bootcampTitle: session.course?.title ?? null,
      hostName: session.mentor?.fullName ?? null,
      startAt: session.startAt.toISOString(),
      endAt: session.endAt.toISOString(),
      canManage,
      canPublish: effectiveSources(this.scope(role), myGrant).length > 0,
      myRole: role,
      myIdentity: userIdentity(user.id),
      state,
      recording,
      endReason: classroom?.endReason ?? null,
      chatEnabled: classroom?.chatEnabled ?? true,
      roomName: classroom?.state === "RUNNING" ? classroom.roomName : null,
      maxParticipants: liveLimits(this.config).classroomParticipants,
      ...(canManage
        ? {
            blockedUserIds: classroom?.blockedUserIds ?? [],
            participants: session.participants.map((p) => ({
              userId: p.studentId,
              identity: userIdentity(p.studentId),
              fullName: p.student.fullName,
            })),
          }
        : {}),
    };
  }

  async start(user: AuthUser, id: string, withRecording = false) {
    await this.session(user, id, true);
    await this.locked(id, async (tx) => {
      const session = await this.session(user, id, true, tx);
      this.open(session);
      const existing = await tx.liveClassroom.findUnique({ where: { sessionId: id } });
      if (existing?.state === "ENDED")
        throw new ConflictException("انتهى الفصل ولا يمكن إعادة فتحه");
      if (existing) {
        if (withRecording) throw new ConflictException("بدأ الفصل بالفعل. يُختار التسجيل قبل بدء الفصل.");
        return;
      }
      const limits = liveLimits(this.config);
      await assertRoomCapacity(tx, limits.concurrentRooms);
      const roomName = CLASSROOM_ROOM_PREFIX + randomUUID();
      if (withRecording) {
        if (!this.recordings || session.delivery !== "ETRA_LIVE") throw new ServiceUnavailableException("التسجيل التلقائي غير متاح لهذه الجلسة.");
        await this.recordings.createRoom(tx, id, roomName, limits.classroomParticipants);
      } else {
        await this.livekit.create(roomName, limits.classroomParticipants);
      }
      await tx.liveClassroom.create({ data: { sessionId: id, roomName, blockedUserIds: [] } });
      await this.activity.audit(tx, {
        kind: "CLASSROOM",
        ref: id,
        actorId: user.id,
        actorRole: user.role,
        action: "ROOM_STARTED",
      });
    });
    return this.status(user, id);
  }

  private async endedRecordingAccess(user: AuthUser, id: string) {
    const session = await this.access.getSessionOrThrow(id);
    if (!session.courseId || session.delivery !== "ETRA_LIVE")
      throw new NotFoundException("التسجيل غير متاح.");
    if (!this.canManage(user, session.mentorId)) {
      if (user.role !== "STUDENT") throw new ForbiddenException("ليس لديك صلاحية عرض التسجيل.");
      const course = await this.prisma.course.findFirst({
        where: { id: session.courseId, status: "PUBLISHED", deletedAt: null }, select: { id: true },
      });
      if (!course) throw new NotFoundException("التسجيل غير متاح.");
      await this.access.ensureCurrentAccess(user.id, session);
    }
    const room = await this.prisma.liveClassroom.findUnique({ where: { sessionId: id } });
    if (room?.blockedUserIds.includes(user.id)) throw new ForbiddenException("تم إيقاف وصولك لهذا الفصل");
    if (!room || this.publicState(session, room) !== "ENDED" || !this.recordings)
      throw new NotFoundException("التسجيل غير متاح.");
    return this.recordings;
  }

  async recordingList(user: AuthUser, id: string) {
    const recordings = await this.endedRecordingAccess(user, id);
    const { parts, pending } = await recordings.status(id, false, true);
    return { parts, pending };
  }

  async recordingPart(user: AuthUser, id: string, partId: string) {
    const recordings = await this.endedRecordingAccess(user, id);
    return recordings.playback(id, partId);
  }

  private requireHealthy() {
    // A stopped/unhealthy reconciler must not silently leave live access unmonitored.
    if (!this.health.healthy()) {
      throw new ServiceUnavailableException("جارٍ التحقق من خدمة الفصل، أعد المحاولة بعد لحظات");
    }
  }

  async token(user: AuthUser, id: string) {
    await this.session(user, id);
    this.requireHealthy();
    return this.locked(id, async (tx) => {
      this.requireHealthy();
      const session = await this.session(user, id, false, tx);
      this.open(session);
      const classroom = await tx.liveClassroom.findUnique({ where: { sessionId: id } });
      if (!classroom || classroom.state !== "RUNNING")
        throw new ConflictException("لم يبدأ الفصل أو انتهى");
      if (classroom.blockedUserIds.includes(user.id))
        throw new ForbiddenException("تم إيقاف وصولك لهذا الفصل");
      const admission = await tx.liveClassroomAdmission.findUnique({
        where: { sessionId_userId: { sessionId: id, userId: user.id } },
      });
      if (admission && Date.now() - admission.lastIssuedAt.getTime() < CLASSROOM_ISSUE_INTERVAL_MS) {
        throw new HttpException("انتظر عشر ثوانٍ قبل إعادة الدخول", 429);
      }
      const role = this.role(user, session.mentorId);
      const scope = this.scope(role);
      // A student's live grant (speak / share) is part of their next token too.
      const grant = role === "student" ? await this.activity.grantFor(tx, "CLASSROOM", id, userIdentity(user.id)) : null;
      const ttl = Math.min(
        CLASSROOM_TOKEN_TTL,
        Math.floor((session.endAt.getTime() - Date.now()) / 1000),
      );
      if (ttl < 1) throw new ConflictException("انتهى وقت الدخول للفصل");
      const profile = await currentProfile(
        (userId) => tx.user.findFirst({ where: { id: userId, deletedAt: null }, select: PROFILE_SELECT }),
        user.id,
        user.fullName,
      );
      const result = await this.livekit.token({
        room: classroom.roomName,
        identity: userIdentity(user.id),
        name: profile.name,
        scope,
        grant,
        attributes: { role, kind: "classroom", ...profileAttributes(profile) },
        maxParticipants: liveLimits(this.config).classroomParticipants,
        ttl,
      });
      await tx.liveClassroomAdmission.upsert({
        where: { sessionId_userId: { sessionId: id, userId: user.id } },
        create: { sessionId: id, userId: user.id, lastIssuedAt: new Date() },
        update: { lastIssuedAt: new Date() },
      });
      if (role === "moderator") {
        // Admin presence is never silent: audited and announced to the room.
        await this.activity.audit(tx, {
          kind: "CLASSROOM",
          ref: id,
          actorId: user.id,
          actorRole: user.role,
          action: "ADMIN_JOINED",
        });
        await this.activity.notice(classroom.roomName, `انضم ${user.fullName} من إدارة إترا إلى الفصل.`);
      }
      return { ...result, roomName: classroom.roomName, canPublish: result.sources.length > 0, role };
    });
  }

  async end(user: AuthUser, id: string) {
    await this.session(user, id, true);
    await this.locked(id, async (tx) => {
      const session = await this.session(user, id, true, tx);
      const classroom = await tx.liveClassroom.findUnique({ where: { sessionId: id } });
      if (!classroom) throw new ConflictException("لم يبدأ الفصل");
      if (classroom.state === "ENDED") return;
      await this.finish(tx, classroom, user.id === session.mentorId ? "HOST" : "ADMIN");
      await this.activity.audit(tx, {
        kind: "CLASSROOM",
        ref: id,
        actorId: user.id,
        actorRole: user.role,
        action: "ROOM_ENDED",
      });
    });
    return this.status(user, id);
  }

  private async finish(tx: Tx, classroom: LiveClassroom, reason: string) {
    await this.livekit.close(classroom.roomName);
    await tx.liveClassroom.update({
      where: { sessionId: classroom.sessionId },
      data: { state: "ENDED", endedAt: new Date(), endReason: reason },
    });
    await this.activity.closeRoom(tx, "CLASSROOM", classroom.sessionId);
  }

  private async managed(user: AuthUser, id: string, tx: Tx) {
    const session = await this.session(user, id, true, tx);
    const classroom = await tx.liveClassroom.findUnique({ where: { sessionId: id } });
    if (!classroom || classroom.state !== "RUNNING") throw new ConflictException("الفصل غير جارٍ");
    return { session, classroom };
  }

  async block(user: AuthUser, id: string, userId: string, blocked: boolean) {
    const session = await this.session(user, id, true);
    if (
      !session.participants.some((p) => p.studentId === userId) ||
      userId === session.mentorId ||
      userId === user.id
    ) {
      throw new ForbiddenException("يمكن إدارة وصول المشاركين في الجلسة فقط");
    }
    await this.locked(id, async (tx) => {
      const { classroom } = await this.managed(user, id, tx);
      const ids = new Set(classroom.blockedUserIds);
      if (blocked) ids.add(userId);
      else ids.delete(userId);
      if (blocked && !classroom.blockedUserIds.includes(userId)) {
        await this.rotate(tx, classroom, [...ids]);
      } else {
        await tx.liveClassroom.update({ where: { sessionId: id }, data: { blockedUserIds: [...ids] } });
      }
      await this.activity.audit(tx, {
        kind: "CLASSROOM",
        ref: id,
        actorId: user.id,
        actorRole: user.role,
        action: blocked ? "PARTICIPANT_BLOCKED" : "PARTICIPANT_UNBLOCKED",
        targetIdentity: userIdentity(userId),
      });
    });
    return this.status(user, id);
  }

  /**
   * Admin view of who is blocked from this bootcamp's live classrooms, across all
   * of its sessions (running or ended — an ended block still hides the recording).
   */
  async courseBlocks(user: AuthUser, courseId: string) {
    if (user.role !== "ADMIN") throw new ForbiddenException("للإدارة فقط");
    const rooms = await this.prisma.liveClassroom.findMany({
      where: { session: { courseId }, NOT: { blockedUserIds: { isEmpty: true } } },
      select: { sessionId: true, state: true, blockedUserIds: true, session: { select: { title: true, startAt: true } } },
    });
    const userIds = [...new Set(rooms.flatMap((r) => r.blockedUserIds))];
    if (!userIds.length) return [];
    const blockAudits = await this.prisma.liveRoomAudit.findMany({
      where: {
        roomKind: "CLASSROOM",
        roomRef: { in: rooms.map((r) => r.sessionId) },
        action: "PARTICIPANT_BLOCKED",
        targetIdentity: { in: userIds.map(userIdentity) },
      },
      orderBy: { createdAt: "desc" },
      select: { roomRef: true, targetIdentity: true, actorId: true, createdAt: true },
    });
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...userIds, ...blockAudits.flatMap((a) => (a.actorId ? [a.actorId] : []))] } },
      select: { id: true, fullName: true, email: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    return userIds.map((userId) => ({
      userId,
      fullName: byId.get(userId)?.fullName ?? null,
      email: byId.get(userId)?.email ?? null,
      sessions: rooms
        .filter((r) => r.blockedUserIds.includes(userId))
        .map((r) => {
          // Latest block event for this person in this room (audits are newest first).
          const last = blockAudits.find((a) => a.roomRef === r.sessionId && a.targetIdentity === userIdentity(userId));
          return {
            sessionId: r.sessionId,
            title: r.session.title,
            startAt: r.session.startAt.toISOString(),
            roomState: r.state,
            blockedAt: last?.createdAt.toISOString() ?? null,
            blockedBy: last?.actorId ? byId.get(last.actorId)?.fullName ?? null : null,
          };
        }),
    }));
  }

  /** Admin lifts a student's block in every live classroom of this bootcamp. */
  async adminUnblockInCourse(user: AuthUser, courseId: string, userId: string) {
    if (user.role !== "ADMIN") throw new ForbiddenException("للإدارة فقط");
    const rooms = await this.prisma.liveClassroom.findMany({
      where: { session: { courseId }, blockedUserIds: { has: userId } },
      select: { sessionId: true },
    });
    if (!rooms.length) throw new NotFoundException("هذا الطالب غير موقوف في أي جلسة بث لهذا المعسكر");
    for (const { sessionId } of rooms) {
      await this.locked(sessionId, async (tx) => {
        const classroom = await tx.liveClassroom.findUnique({ where: { sessionId } });
        if (!classroom?.blockedUserIds.includes(userId)) return;
        // Unblocking never needs a room rotation: it only widens access.
        await tx.liveClassroom.update({
          where: { sessionId },
          data: { blockedUserIds: classroom.blockedUserIds.filter((id) => id !== userId) },
        });
        await this.activity.audit(tx, {
          kind: "CLASSROOM",
          ref: sessionId,
          actorId: user.id,
          actorRole: user.role,
          action: "PARTICIPANT_UNBLOCKED",
          targetIdentity: userIdentity(userId),
          detail: "admin:bootcamp-page",
        });
      });
    }
    return { unblockedSessions: rooms.length };
  }

  /** Disconnect without blocking: the participant may re-enter with a fresh token. */
  async remove(user: AuthUser, id: string, identity: string) {
    await this.locked(id, async (tx) => {
      const { session, classroom } = await this.managed(user, id, tx);
      if (identity === userIdentity(session.mentorId) || identity === userIdentity(user.id))
        throw new ForbiddenException("لا يمكن إخراج المضيف أو نفسك");
      await this.livekit.remove(classroom.roomName, identity);
      await this.activity.audit(tx, {
        kind: "CLASSROOM",
        ref: id,
        actorId: user.id,
        actorRole: user.role,
        action: "PARTICIPANT_REMOVED",
        targetIdentity: identity,
      });
    });
    return { removed: identity };
  }

  async mute(user: AuthUser, id: string, identity: string, trackSid: string) {
    await this.locked(id, async (tx) => {
      const { classroom } = await this.managed(user, id, tx);
      await this.livekit.mute(classroom.roomName, identity, trackSid);
      await this.activity.audit(tx, {
        kind: "CLASSROOM",
        ref: id,
        actorId: user.id,
        actorRole: user.role,
        action: "TRACK_MUTED",
        targetIdentity: identity,
      });
    });
    return { muted: trackSid };
  }

  async setChat(user: AuthUser, id: string, enabled: boolean) {
    const roomName = await this.locked(id, async (tx) => {
      const { classroom } = await this.managed(user, id, tx);
      await tx.liveClassroom.update({ where: { sessionId: id }, data: { chatEnabled: enabled } });
      await this.activity.audit(tx, {
        kind: "CLASSROOM",
        ref: id,
        actorId: user.id,
        actorRole: user.role,
        action: enabled ? "CHAT_OPENED" : "CHAT_CLOSED",
      });
      return classroom.roomName;
    });
    await this.activity.notice(roomName, enabled ? "فتح المضيف المحادثة." : "أغلق المضيف المحادثة.");
    return { chatEnabled: enabled };
  }

  /**
   * Host grants a student the right to speak (mic + camera) and/or share
   * the screen, live. Students are subscribe-only by default; the grant is
   * the explicit classroom policy that widens it, per student and revocable.
   */
  async grant(user: AuthUser, id: string, dto: { identity: string; speak?: boolean; share?: boolean }) {
    return this.locked(id, async (tx) => {
      const { session, classroom } = await this.managed(user, id, tx);
      const match = /^etra-([0-9a-f-]{36})$/i.exec(dto.identity);
      if (!match) throw new BadRequestException("الصلاحيات تُمنح لطلاب المعسكر فقط");
      const targetId = match[1]!;
      if (targetId === session.mentorId) throw new BadRequestException("المضيف يملك كل الصلاحيات أصلاً");
      if (classroom.blockedUserIds.includes(targetId)) throw new ForbiddenException("هذا الطالب موقوف في الفصل");
      const target = await tx.user.findFirst({ where: { id: targetId, status: "ACTIVE", deletedAt: null } });
      if (!target) throw new NotFoundException("المشارك غير موجود");
      const role = this.role(target as AuthUser, session.mentorId);
      if (role !== "student") throw new BadRequestException("المضيف والإدارة يملكون الصلاحيات أصلاً");
      const admitted = await tx.liveClassroomAdmission.findUnique({ where: { sessionId_userId: { sessionId: id, userId: targetId } } });
      if (!admitted) throw new ConflictException("الطالب ليس في الفصل الآن");
      const actor: RoomActor = {
        kind: "CLASSROOM",
        ref: id,
        roomName: classroom.roomName,
        identity: userIdentity(user.id),
        name: user.fullName,
        role: this.role(user, session.mentorId),
        userId: user.id,
        canManage: true,
        chatEnabled: classroom.chatEnabled,
      };
      return this.activity.setGrant(
        tx,
        actor,
        { identity: dto.identity, name: target.fullName, scope: this.scope(role) },
        { ...(dto.speak !== undefined ? { speak: dto.speak } : {}), ...(dto.share !== undefined ? { share: dto.share } : {}) },
      );
    });
  }

  /** Current, fully re-verified actor for chat/hand/telemetry. */
  async actor(user: AuthUser, id: string): Promise<RoomActor> {
    const session = await this.session(user, id);
    const classroom = await this.prisma.liveClassroom.findUnique({ where: { sessionId: id } });
    if (!classroom || classroom.state !== "RUNNING") throw new ConflictException("الفصل غير جارٍ");
    if (classroom.blockedUserIds.includes(user.id))
      throw new ForbiddenException("تم إيقاف وصولك لهذا الفصل");
    return {
      kind: "CLASSROOM",
      ref: id,
      roomName: classroom.roomName,
      identity: userIdentity(user.id),
      name: user.fullName,
      role: this.role(user, session.mentorId),
      userId: user.id,
      canManage: this.canManage(user, session.mentorId),
      chatEnabled: classroom.chatEnabled,
    };
  }

  private async rotate(tx: Tx, classroom: LiveClassroom, blockedUserIds = classroom.blockedUserIds) {
    // Never reuse an old room: a cached self-hosted JWT can recreate it, but cannot
    // subscribe to the replacement room. Re-authorized clients join the new room.
    const roomName = CLASSROOM_ROOM_PREFIX + randomUUID();
    await this.livekit.close(classroom.roomName);
    const capacity = liveLimits(this.config).classroomParticipants;
    if (this.recordings && await this.recordings.optedIn(tx, classroom.sessionId)) {
      await this.recordings.createRoom(tx, classroom.sessionId, roomName, capacity);
    } else {
      await this.livekit.create(roomName, capacity);
    }
    await tx.liveClassroom.update({
      where: { sessionId: classroom.sessionId },
      data: { roomName, blockedUserIds, retiredRoomNames: { push: classroom.roomName } },
    });
    await tx.liveClassroomAdmission.deleteMany({ where: { sessionId: classroom.sessionId } });
    await this.activity.closeRoom(tx, "CLASSROOM", classroom.sessionId, classroom.roomName);
  }

  /** Re-verifies every issued identity and the SFU's view of each running classroom. */
  async reconcileRooms() {
    const classrooms = await this.prisma.liveClassroom.findMany({ where: { state: "RUNNING" } });
    for (const row of classrooms) {
      await this.locked(row.sessionId, async (tx) => {
        const classroom = await tx.liveClassroom.findUnique({ where: { sessionId: row.sessionId } });
        if (!classroom || classroom.state !== "RUNNING") return;
        const session = await tx.liveSession.findUnique({ where: { id: row.sessionId } });
        if (
          !session ||
          !session.courseId ||
          session.deletedAt ||
          session.status !== "SCHEDULED" ||
          !isSessionJoinable(session)
        ) {
          const reason = !session || session.deletedAt || session.status !== "SCHEDULED" ? "SESSION_CHANGED" : "SCHEDULE";
          await this.finish(tx, classroom, reason);
          await this.activity.audit(tx, { kind: "CLASSROOM", ref: row.sessionId, action: "ROOM_ENDED_BY_SYSTEM", detail: reason });
          return;
        }
        const admissions = await tx.liveClassroomAdmission.findMany({ where: { sessionId: row.sessionId } });
        const grants = await this.activity.grants(tx, "CLASSROOM", row.sessionId);
        // Check issued identities even when offline: revocation rotates before replay.
        const permissions = new Map<string, boolean>();
        const roles = new Map<string, RoomRole>();
        let revoked = false;
        for (const admission of admissions) {
          const user = await tx.user.findFirst({
            where: { id: admission.userId, status: "ACTIVE", deletedAt: null },
          });
          if (!user || !this.classroomAllowed(user, session) || classroom.blockedUserIds.includes(user.id)) {
            revoked = true;
            break;
          }
          try {
            await this.access.ensureCanView(user as AuthUser, row.sessionId, new Date(), tx);
            const role = this.role(user as AuthUser, session.mentorId);
            // Role default widened by any live grant: what the SFU must show.
            permissions.set(userIdentity(user.id), effectiveSources(this.scope(role), grants.get(userIdentity(user.id))).length > 0);
            roles.set(userIdentity(user.id), role);
          } catch (error) {
            if (error instanceof ForbiddenException || error instanceof NotFoundException) {
              revoked = true;
              break;
            }
            throw error;
          }
        }
        const connected = await this.livekit.participants(classroom.roomName);
        const includesRecorder = connected.some((p) => p.kind === EGRESS_PARTICIPANT_KIND);
        const recordingEnabled = includesRecorder && this.recordings && await this.recordings.optedIn(tx, row.sessionId);
        const participants = recordingEnabled ? connected.filter((p) => p.kind !== EGRESS_PARTICIPANT_KIND) : connected;
        this.health.observe(classroom.roomName, participants);
        if (
          revoked ||
          participants.some(
            (p) => !permissions.has(p.identity) || p.permission?.canPublish !== permissions.get(p.identity),
          )
        ) {
          await this.rotate(tx, classroom);
          await this.activity.audit(tx, { kind: "CLASSROOM", ref: row.sessionId, action: "ROOM_ROTATED_BY_SYSTEM" });
          return;
        }
        await this.activity.syncPresence(tx, "CLASSROOM", row.sessionId, classroom.roomName, participants, roles);
      });
    }
  }
}
