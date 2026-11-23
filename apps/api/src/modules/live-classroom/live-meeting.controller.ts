import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UnauthorizedException,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { AuthUser } from "@etra/types";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { LiveMeetingService, type MeetingPrincipal } from "./live-meeting.service";
import { LiveRoomActivityService } from "./live-room-activity.service";
import {
  ChatMessageDto,
  ChatPolicyDto,
  CreatePollDto,
  GrantDto,
  VotePollDto,
  CreateInviteLinkDto,
  MeetingAccessDto,
  CreateMeetingDto,
  DecisionDto,
  GuestJoinDto,
  HandDto,
  InviteUsersDto,
  MuteDto,
  ParticipantActionDto,
  RedeemInviteDto,
  TelemetryDto,
  ConnectionEventDto,
  parseIdentity,
} from "./dto/live-room.dto";

const ALL = ["ADMIN", "MENTOR", "STUDENT", "FINANCE", "AMBASSADOR"] as const;
export const GUEST_HEADER = "x-etra-meeting-guest";

function guest(key: string | undefined): MeetingPrincipal {
  // Same shape as an invite secret: 32 random bytes, base64url.
  if (!key || !/^[A-Za-z0-9_-]{43}$/.test(key)) throw new UnauthorizedException("مفتاح الضيف غير صالح");
  return { type: "guest", key };
}

@Controller("live-meetings")
@Roles(...ALL)
export class LiveMeetingController {
  constructor(
    private readonly meetings: LiveMeetingService,
    private readonly activity: LiveRoomActivityService,
  ) {}

  private user(user: AuthUser): MeetingPrincipal {
    return { type: "user", user };
  }

  // ---- Admin management ----
  @Get()
  @Roles("ADMIN")
  @Header("Cache-Control", "no-store")
  list(@CurrentUser() user: AuthUser, @Query("q") q?: string, @Query("status") status?: string) {
    return this.meetings.list(user, { q, status });
  }

  @Get("candidates")
  @Roles("ADMIN")
  @Header("Cache-Control", "no-store")
  candidates(@CurrentUser() user: AuthUser, @Query("q") q = "") {
    return this.meetings.candidates(user, String(q));
  }

  @Post()
  @Roles("ADMIN", "MENTOR")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateMeetingDto) {
    return this.meetings.create(user, dto);
  }

  // ---- Invitation redemption ----
  @Post("join")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  redeem(@CurrentUser() user: AuthUser, @Body() dto: RedeemInviteDto) {
    return this.meetings.redeem(user, dto.invite);
  }

  // ---- Authenticated participants and managers ----
  @Get(":id")
  @Header("Cache-Control", "no-store")
  status(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.meetings.status(this.user(user), id);
  }

  @Post(":id/token")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  token(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.meetings.token(this.user(user), id);
  }

  @Post(":id/start")
  @HttpCode(200)
  start(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.meetings.start(user, id);
  }

  @Post(":id/end")
  @HttpCode(200)
  end(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.meetings.end(user, id);
  }

  @Post(":id/invitees")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  invite(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: InviteUsersDto) {
    return this.meetings.inviteUsers(user, id, dto);
  }

  @Post(":id/links")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  createLink(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: CreateInviteLinkDto) {
    return this.meetings.createLink(user, id, dto);
  }

  /** Permanent, copyable meeting link (admins only — enforced in the service too). */
  @Get(":id/share-link")
  @Roles("ADMIN")
  @Header("Cache-Control", "no-store")
  shareLink(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.meetings.shareLink(user, id);
  }

  @Post(":id/share-link/reset")
  @Roles("ADMIN")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  resetShareLink(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.meetings.shareLink(user, id, { reset: true });
  }

  @Post(":id/access")
  @Roles("ADMIN")
  updateAccess(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: MeetingAccessDto) {
    return this.meetings.updateAccess(user, id, dto);
  }

  @Delete(":id/links/:inviteId")
  revokeLink(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("inviteId", ParseUUIDPipe) inviteId: string,
  ) {
    return this.meetings.revokeLink(user, id, inviteId);
  }

  @Post(":id/seats/:seatId/decision")
  @HttpCode(200)
  decide(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("seatId", ParseUUIDPipe) seatId: string,
    @Body() dto: DecisionDto,
  ) {
    return this.meetings.decide(user, id, seatId, dto.decision);
  }

  @Post(":id/seats/:seatId/block")
  @HttpCode(200)
  block(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("seatId", ParseUUIDPipe) seatId: string,
  ) {
    return this.meetings.block(user, id, seatId, true);
  }

  @Delete(":id/seats/:seatId/block")
  unblock(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("seatId", ParseUUIDPipe) seatId: string,
  ) {
    return this.meetings.block(user, id, seatId, false);
  }

  @Post(":id/participants/remove")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  remove(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: ParticipantActionDto) {
    return this.meetings.remove(user, id, dto.identity);
  }

  @Post(":id/participants/mute")
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  mute(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: MuteDto) {
    return this.meetings.mute(user, id, dto.identity, dto.trackSid);
  }

  @Post(":id/chat-policy")
  @HttpCode(200)
  chatPolicy(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: ChatPolicyDto) {
    return this.meetings.setChat(user, id, dto.enabled);
  }

  @Get(":id/chat")
  @Header("Cache-Control", "no-store")
  async chat(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.activity.history(await this.meetings.actor(this.user(user), id));
  }

  @Post(":id/chat")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async post(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: ChatMessageDto) {
    return this.activity.post(await this.meetings.actor(this.user(user), id), dto);
  }

  @Delete(":id/chat/:messageId")
  async deleteMessage(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("messageId", ParseUUIDPipe) messageId: string,
  ) {
    return this.activity.deleteMessage(await this.meetings.actor(this.user(user), id), messageId);
  }

  @Post(":id/chat/:messageId/answered")
  @HttpCode(200)
  async answered(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("messageId", ParseUUIDPipe) messageId: string,
  ) {
    return this.activity.markAnswered(await this.meetings.actor(this.user(user), id), messageId);
  }

  /** Host/co-host grants a participant speaking and/or screen sharing, live. */
  @Post(":id/participants/permissions")
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  grant(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: GrantDto) {
    return this.meetings.grant(user, id, dto);
  }

  @Get(":id/polls")
  @Header("Cache-Control", "no-store")
  async polls(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.activity.polls(await this.meetings.actor(this.user(user), id));
  }

  @Post(":id/polls")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async createPoll(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: CreatePollDto) {
    return this.activity.createPoll(await this.meetings.actor(this.user(user), id), dto);
  }

  @Post(":id/polls/:pollId/vote")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async vote(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("pollId", ParseUUIDPipe) pollId: string,
    @Body() dto: VotePollDto,
  ) {
    return this.activity.vote(await this.meetings.actor(this.user(user), id), pollId, dto.option);
  }

  @Post(":id/polls/:pollId/close")
  @HttpCode(200)
  async closePoll(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Param("pollId", ParseUUIDPipe) pollId: string) {
    return this.activity.closePoll(await this.meetings.actor(this.user(user), id), pollId);
  }

  @Post(":id/hand")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async hand(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: HandDto) {
    return this.activity.setHand(await this.meetings.actor(this.user(user), id), dto.raised);
  }

  @Delete(":id/hand/:identity")
  async lowerHand(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("identity") identity: string,
  ) {
    return this.activity.setHand(await this.meetings.actor(this.user(user), id), false, parseIdentity(identity));
  }

  @Post(":id/telemetry")
  @HttpCode(200)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  async telemetry(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: TelemetryDto) {
    return this.activity.telemetry(await this.meetings.actor(this.user(user), id), dto);
  }

  @Post(":id/connection")
  @HttpCode(200)
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  async connection(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: ConnectionEventDto) {
    return this.activity.connectionEvent(await this.meetings.actor(this.user(user), id), dto);
  }
}

/**
 * Isolated guest surface: no ETRA account, never a management route. Kept in its
 * own controller with no class-level @Roles — the global RolesGuard does not honour
 * @Public(), so inheriting the roles of LiveMeetingController would reject guests.
 */
@Controller("live-meetings/guest")
export class LiveMeetingGuestController {
  constructor(
    private readonly meetings: LiveMeetingService,
    private readonly activity: LiveRoomActivityService,
  ) {}

  /** What a link holder may see before choosing to sign in or join as a guest. */
  @Public()
  @Post("preview")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  // Keyed by address, and behind CranL every visitor shares one (etra-throttler.guard.ts):
  // preview/join limits are platform-wide ceilings for a 256-bit link secret, sized for
  // a full meeting arriving together, not per-person brute-force limits.
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  preview(@Body() dto: RedeemInviteDto) {
    return this.meetings.preview(dto.invite);
  }

  @Public()
  @Post("join")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  guestJoin(@Body() dto: GuestJoinDto) {
    return this.meetings.guestJoin(dto.invite, dto.displayName);
  }

  @Public()
  @Get(":id")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  guestStatus(@Param("id", ParseUUIDPipe) id: string, @Headers(GUEST_HEADER) key?: string) {
    return this.meetings.status(guest(key), id);
  }

  @Public()
  @Post(":id/token")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  guestToken(@Param("id", ParseUUIDPipe) id: string, @Headers(GUEST_HEADER) key?: string) {
    return this.meetings.token(guest(key), id);
  }

  @Public()
  @Get(":id/chat")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async guestChat(@Param("id", ParseUUIDPipe) id: string, @Headers(GUEST_HEADER) key?: string) {
    return this.activity.history(await this.meetings.actor(guest(key), id));
  }

  @Public()
  @Post(":id/chat")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async guestPost(@Param("id", ParseUUIDPipe) id: string, @Body() dto: ChatMessageDto, @Headers(GUEST_HEADER) key?: string) {
    return this.activity.post(await this.meetings.actor(guest(key), id), dto);
  }

  @Public()
  @Get(":id/polls")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async guestPolls(@Param("id", ParseUUIDPipe) id: string, @Headers(GUEST_HEADER) key?: string) {
    return this.activity.polls(await this.meetings.actor(guest(key), id));
  }

  /** Guests vote like anyone else; they can never create or close a poll. */
  @Public()
  @Post(":id/polls/:pollId/vote")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async guestVote(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("pollId", ParseUUIDPipe) pollId: string,
    @Body() dto: VotePollDto,
    @Headers(GUEST_HEADER) key?: string,
  ) {
    return this.activity.vote(await this.meetings.actor(guest(key), id), pollId, dto.option);
  }

  @Public()
  @Post(":id/hand")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async guestHand(@Param("id", ParseUUIDPipe) id: string, @Body() dto: HandDto, @Headers(GUEST_HEADER) key?: string) {
    return this.activity.setHand(await this.meetings.actor(guest(key), id), dto.raised);
  }

  @Public()
  @Post(":id/telemetry")
  @HttpCode(200)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  async guestTelemetry(@Param("id", ParseUUIDPipe) id: string, @Body() dto: TelemetryDto, @Headers(GUEST_HEADER) key?: string) {
    return this.activity.telemetry(await this.meetings.actor(guest(key), id), dto);
  }

  @Public()
  @Post(":id/connection")
  @HttpCode(200)
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  async guestConnection(@Param("id", ParseUUIDPipe) id: string, @Body() dto: ConnectionEventDto, @Headers(GUEST_HEADER) key?: string) {
    return this.activity.connectionEvent(await this.meetings.actor(guest(key), id), dto);
  }

}
