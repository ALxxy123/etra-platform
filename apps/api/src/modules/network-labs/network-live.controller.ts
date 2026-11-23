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
import type { AuthUser } from "@etra/types";
import { z } from "zod";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { NetworkLiveService } from "./network-live.service";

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
    const body = z
      .object({
        revision: z.number().int().min(0),
        published: z.boolean(),
        mentorIds: z.array(z.string().uuid()).max(10).optional(),
        templateId: z
          .string()
          .regex(/^[a-z][a-z0-9-]{1,47}$/)
          .optional(),
        templateVersion: z
          .string()
          .regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}$/)
          .optional(),
      })
      .strict()
      .safeParse(raw);
    if (!body.success) throw new BadRequestException("طلب تحديث غير صالح");
    return this.live.update(
      user,
      id,
      body.data.revision,
      body.data.published,
      body.data.mentorIds,
      body.data.templateId,
      body.data.templateVersion,
    );
  }
  @Get("labs/:id/attempts") @Roles("ADMIN", "MENTOR") attempts(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.live.attempts(user, id);
  }
  @Post("labs/:id/start") start(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.live.start(user, id);
  }
  @Post("attempts/:id/action") action(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    const parsed = z
      .object({
        action: z.enum(["command", "reset", "submit", "stop"]),
        node: z
          .string()
          .regex(/^[a-z][a-z0-9_]{0,15}$/)
          .optional(),
        command: z.string().max(180).optional(),
      })
      .strict()
      .safeParse(raw);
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
