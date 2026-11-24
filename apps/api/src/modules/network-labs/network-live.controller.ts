import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { AuthUser } from "@etra/types";
import { z } from "zod";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { NetworkLiveService } from "./network-live.service";

const actionBody = z
  .object({
    action: z.enum(["command", "reset", "submit", "stop"]),
    node: z
      .string()
      .regex(/^[a-z][a-z0-9_]{0,15}$/)
      .optional(),
    command: z.string().max(180).optional(),
  })
  .strict();

@Controller("network-labs/live")
@Roles("ADMIN", "MENTOR", "STUDENT")
export class NetworkLiveController {
  constructor(private readonly live: NetworkLiveService) {}
  @Get("access") access(@CurrentUser() user: AuthUser) {
    return this.live.access(user);
  }
  @Get("options") @Roles("ADMIN") options(@CurrentUser() user: AuthUser) {
    return this.live.options(user);
  }
  @Get("labs") list(@CurrentUser() user: AuthUser) {
    return this.live.list(user);
  }
  @Get("attempts") active(@CurrentUser() user: AuthUser) {
    return this.live.ownActive(user);
  }
  // Polled every few seconds while devices start.
  @Get("attempts/:id")
  @Throttle({ default: { ttl: 60_000, limit: 90 } })
  attempt(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.live.attempt(user, id);
  }
  @Post("labs") @Roles("ADMIN") create(
    @CurrentUser() user: AuthUser,
    @Body() body: unknown,
  ) {
    return this.live.create(user, body);
  }
  @Put("labs/:id") @Roles("ADMIN", "MENTOR") update(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.live.update(user, id, raw);
  }
  @Get("labs/:id/attempts") @Roles("ADMIN", "MENTOR") attempts(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.live.attempts(user, id);
  }
  @Get("labs/:id/attempts/:attemptId/commands") @Roles("ADMIN", "MENTOR") commands(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("attemptId", ParseUUIDPipe) attemptId: string,
  ) {
    return this.live.attemptCommands(user, id, attemptId);
  }
  @Post("labs/:id/start")
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  start(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.live.start(user, id);
  }
  @Post("attempts/:id/action")
  @Throttle({ default: { ttl: 60_000, limit: 40 } })
  action(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    const parsed = actionBody.safeParse(raw);
    if (!parsed.success) throw new BadRequestException("طلب غير صالح");
    return this.live.action(
      user,
      id,
      parsed.data.action,
      parsed.data.node,
      parsed.data.command,
    );
  }
}
