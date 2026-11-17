import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { AuthUser } from "@etra/types";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { LiveClassroomService } from "./live-classroom.service";
import { LiveRoomActivityService } from "./live-room-activity.service";
import {
  ChatMessageDto,
  ChatPolicyDto,
  CreatePollDto,
  GrantDto,
  VotePollDto,
  HandDto,
  MuteDto,
  ParticipantActionDto,
  TelemetryDto,
  ConnectionEventDto,
  parseIdentity,
} from "./dto/live-room.dto";

@Controller("live-classroom")
@Roles("ADMIN", "MENTOR", "STUDENT")
export class LiveClassroomController {
  constructor(
    private readonly classrooms: LiveClassroomService,
    private readonly activity: LiveRoomActivityService,
  ) {}

  @Get("availability")
  @Roles("ADMIN", "MENTOR", "STUDENT", "FINANCE", "AMBASSADOR")
  @Header("Cache-Control", "no-store")
  availability(@CurrentUser() user: AuthUser) {
    return this.classrooms.availability(user);
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  status(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.classrooms.status(user, id);
  }

  @Post(":id/token")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  token(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.classrooms.token(user, id);
  }

  @Post(":id/start")
  @Roles("ADMIN", "MENTOR")
  start(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.classrooms.start(user, id);
  }

  @Post(":id/start-with-recording")
  @Roles("ADMIN", "MENTOR")
  startWithRecording(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.classrooms.start(user, id, true);
  }

  @Get(":id/recordings")
  @Header("Cache-Control", "no-store")
  recordingList(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.classrooms.recordingList(user, id);
  }

  @Get(":id/recordings/:partId")
  @Header("Cache-Control", "no-store")
  recordingPart(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("partId", ParseUUIDPipe) partId: string,
  ) {
    return this.classrooms.recordingPart(user, id, partId);
  }

  @Post(":id/end")
  @Roles("ADMIN", "MENTOR")
  end(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.classrooms.end(user, id);
  }

  @Post(":id/blocks/:userId")
  @Roles("ADMIN", "MENTOR")
  block(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("userId", ParseUUIDPipe) userId: string,
  ) {
    return this.classrooms.block(user, id, userId, true);
  }

  @Delete(":id/blocks/:userId")
  @Roles("ADMIN", "MENTOR")
  unblock(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("userId", ParseUUIDPipe) userId: string,
  ) {
    return this.classrooms.block(user, id, userId, false);
  }

  @Post(":id/participants/remove")
  @Roles("ADMIN", "MENTOR")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  remove(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: ParticipantActionDto) {
    return this.classrooms.remove(user, id, dto.identity);
  }

  @Post(":id/participants/mute")
  @Roles("ADMIN", "MENTOR")
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  mute(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: MuteDto) {
    return this.classrooms.mute(user, id, dto.identity, dto.trackSid);
  }

  @Post(":id/chat-policy")
  @Roles("ADMIN", "MENTOR")
  @HttpCode(200)
  chatPolicy(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: ChatPolicyDto) {
    return this.classrooms.setChat(user, id, dto.enabled);
  }

  @Get(":id/chat")
  @Header("Cache-Control", "no-store")
  async chat(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.activity.history(await this.classrooms.actor(user, id));
  }

  @Post(":id/chat")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async post(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: ChatMessageDto) {
    return this.activity.post(await this.classrooms.actor(user, id), dto);
  }

  @Delete(":id/chat/:messageId")
  @Roles("ADMIN", "MENTOR")
  async deleteMessage(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("messageId", ParseUUIDPipe) messageId: string,
  ) {
    return this.activity.deleteMessage(await this.classrooms.actor(user, id), messageId);
  }

  @Post(":id/chat/:messageId/answered")
  @Roles("ADMIN", "MENTOR")
  @HttpCode(200)
  async answered(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("messageId", ParseUUIDPipe) messageId: string,
  ) {
    return this.activity.markAnswered(await this.classrooms.actor(user, id), messageId);
  }

  /** Host grants a student speaking and/or screen sharing, live. */
  @Post(":id/participants/permissions")
  @Roles("ADMIN", "MENTOR")
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  grant(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: GrantDto) {
    return this.classrooms.grant(user, id, dto);
  }

  @Get(":id/polls")
  @Header("Cache-Control", "no-store")
  async polls(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.activity.polls(await this.classrooms.actor(user, id));
  }

  @Post(":id/polls")
  @Roles("ADMIN", "MENTOR")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async createPoll(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: CreatePollDto) {
    return this.activity.createPoll(await this.classrooms.actor(user, id), dto);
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
    return this.activity.vote(await this.classrooms.actor(user, id), pollId, dto.option);
  }

  @Post(":id/polls/:pollId/close")
  @Roles("ADMIN", "MENTOR")
  @HttpCode(200)
  async closePoll(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Param("pollId", ParseUUIDPipe) pollId: string) {
    return this.activity.closePoll(await this.classrooms.actor(user, id), pollId);
  }

  @Post(":id/hand")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async hand(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: HandDto) {
    return this.activity.setHand(await this.classrooms.actor(user, id), dto.raised);
  }

  @Delete(":id/hand/:identity")
  @Roles("ADMIN", "MENTOR")
  async lowerHand(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("identity") identity: string,
  ) {
    return this.activity.setHand(await this.classrooms.actor(user, id), false, parseIdentity(identity));
  }

  @Post(":id/telemetry")
  @HttpCode(200)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  async telemetry(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: TelemetryDto) {
    return this.activity.telemetry(await this.classrooms.actor(user, id), dto);
  }

  @Post(":id/connection")
  @HttpCode(200)
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  async connection(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string, @Body() dto: ConnectionEventDto) {
    return this.activity.connectionEvent(await this.classrooms.actor(user, id), dto);
  }
}
