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
import { z } from "zod";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ROLES } from "@etra/constants";
import type { AuthUser } from "@etra/types";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { GuidanceFeature } from "../guidance/core/guidance-feature.decorator";
import { NetworkLabStudioService } from "./network-lab-studio.service";
import { NetworkLabsService } from "./network-labs.service";
const revision = z.number().int().min(0);
function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const value = schema.safeParse(raw);
  if (!value.success)
    throw new BadRequestException(
      value.error.issues.map((i) => i.message).join("، "),
    );
  return value.data;
}
@GuidanceFeature()
@ApiBearerAuth()
@ApiTags("network-lab-studio")
@Roles(ROLES.MENTOR, ROLES.ADMIN)
@Controller("network-labs/studio")
export class NetworkLabStudioController {
  constructor(
    private readonly studio: NetworkLabStudioService,
    private readonly attempts: NetworkLabsService,
  ) {}
  @Get("access") access(@CurrentUser() user: AuthUser) {
    return this.studio.access(user);
  }
  @Get("assignment-options") @Roles(ROLES.ADMIN) options(
    @CurrentUser() user: AuthUser,
  ) {
    return this.studio.assignmentOptions(user);
  }
  @Put("tracks/:trackId/assignment") @Roles(ROLES.ADMIN) assign(
    @CurrentUser() user: AuthUser,
    @Param("trackId", ParseUUIDPipe) trackId: string,
    @Body() raw: unknown,
  ) {
    const body = parse(
      z.object({ mentorId: z.string().uuid().nullable() }).strict(),
      raw,
    );
    return this.studio.assign(user, trackId, body.mentorId);
  }
  @Get("tracks/:trackId/labs") list(
    @CurrentUser() user: AuthUser,
    @Param("trackId", ParseUUIDPipe) trackId: string,
  ) {
    return this.studio.list(user, trackId);
  }
  @Post("tracks/:trackId/labs") create(
    @CurrentUser() user: AuthUser,
    @Param("trackId", ParseUUIDPipe) trackId: string,
    @Body() raw: unknown,
  ) {
    return this.studio.create(user, trackId, raw);
  }
  @Get("labs/:id") get(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.studio.get(user, id);
  }
  @Put("labs/:id") save(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    const body = parse(
      z.object({ revision, definition: z.unknown() }).strict(),
      raw,
    );
    return this.studio.save(user, id, body.revision, body.definition);
  }
  @Post("labs/:id/test") test(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.studio.test(
      user,
      id,
      parse(z.object({ revision }).strict(), raw).revision,
    );
  }
  @Post("labs/:id/publish") publish(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.studio.publish(
      user,
      id,
      parse(z.object({ revision }).strict(), raw).revision,
    );
  }
  @Post("labs/:id/unpublish") unpublish(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.studio.unpublish(
      user,
      id,
      parse(z.object({ revision }).strict(), raw).revision,
    );
  }
  @Get("tracks/:trackId/library") library(
    @CurrentUser() user: AuthUser,
    @Param("trackId", ParseUUIDPipe) trackId: string,
  ) {
    return this.studio.library(user, trackId);
  }
  @Put("tracks/:trackId/library") saveLibrary(
    @CurrentUser() user: AuthUser,
    @Param("trackId", ParseUUIDPipe) trackId: string,
    @Body() raw: unknown,
  ) {
    const body = parse(
      z.object({ revision, commands: z.unknown() }).strict(),
      raw,
    );
    return this.studio.saveLibrary(user, trackId, body.revision, body.commands);
  }
  @Get("tracks/:trackId/audit") audit(
    @CurrentUser() user: AuthUser,
    @Param("trackId", ParseUUIDPipe) trackId: string,
  ) {
    return this.studio.audits(user, trackId);
  }
  @Post("labs/:id/preview") preview(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.attempts.createPreview(
      user,
      id,
      parse(z.object({ revision }).strict(), raw).revision,
    );
  }
  @Get("previews/:id") getPreview(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.attempts.get(user.id, id, user);
  }
  @Post("previews/:id/commands") command(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.attempts.mutate(user.id, id, "command", raw, user);
  }
  @Post("previews/:id/reset") reset(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.attempts.mutate(user.id, id, "reset", raw, user);
  }
  @Post("previews/:id/submit") submit(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.attempts.mutate(user.id, id, "submit", raw, user);
  }
}
