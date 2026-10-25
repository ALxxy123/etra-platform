import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  ParseUUIDPipe,
  BadRequestException,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthUser } from "@etra/types";
import { z } from "zod";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { GuidanceFeature } from "../guidance/core/guidance-feature.decorator";
import { GuidanceLabsService } from "./guidance-labs.service";
import { labListQuery } from "./lab-list-query";
const revision = z.number().int().min(0),
  revisionOnly = z.object({ revision }).strict();
function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const r = schema.safeParse(raw);
  if (!r.success)
    throw new BadRequestException(
      r.error.issues.map((i) => i.message).join("، "),
    );
  return r.data;
}
@GuidanceFeature()
@ApiBearerAuth()
@ApiTags("guidance-labs-studio")
@Roles("MENTOR", "ADMIN")
@Controller("guidance-labs/studio")
export class GuidanceLabsStudioController {
  constructor(private readonly labs: GuidanceLabsService) {}
  @Get("access") access(@CurrentUser() u: AuthUser) {
    return this.labs.access(u);
  }
  @Get("templates") templates(@CurrentUser() u: AuthUser) {
    return this.labs.templates(u);
  }
  @Get("assignment-options") @Roles("ADMIN") options(
    @CurrentUser() u: AuthUser,
  ) {
    return this.labs.options(u);
  }
  @Put("tracks/:id/assignment") @Roles("ADMIN") assign(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.labs.assign(
      u,
      id,
      parse(z.object({ mentorId: z.string().uuid().nullable() }).strict(), raw)
        .mentorId,
    );
  }
  @Get("tracks/:id/labs") list(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.labs.listLabs(u, id);
  }
  @Post("tracks/:id/labs") create(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.labs.createLab(u, id, raw);
  }
  @Get("labs/:id") get(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.labs.getLab(u, id);
  }
  @Put("labs/:id") save(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    const b = parse(
      z.object({ revision, definition: z.unknown() }).strict(),
      raw,
    );
    return this.labs.saveLab(u, id, b.revision, b.definition);
  }
  @Post("labs/:id/readiness") readiness(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.labs.readiness(u, id, parse(revisionOnly, raw).revision);
  }
  @Post("labs/:id/publish") publish(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.labs.publish(u, id, parse(revisionOnly, raw).revision, true);
  }
  @Post("labs/:id/unpublish") unpublish(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.labs.publish(u, id, parse(revisionOnly, raw).revision, false);
  }
  @Get("tracks/:id/reviews") reviews(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: Record<string, string>,
  ) {
    return this.labs.reviews(u, id, labListQuery(query));
  }
  @Get("reviews") allReviews(
    @CurrentUser() u: AuthUser,
    @Query() query: Record<string, string>,
  ) {
    return this.labs.reviews(u, undefined, labListQuery(query));
  }
  @Get("reviews/:id") reviewDetail(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.labs.getReview(u, id);
  }
  @Post("reviews/:id") review(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.labs.review(u, id, raw);
  }
  @Get("tracks/:id/audit") audit(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.labs.audit(u, id);
  }
}
@GuidanceFeature()
@ApiBearerAuth()
@ApiTags("guidance-labs")
@Roles("STUDENT")
@Controller("guidance-labs")
export class GuidanceLabsController {
  constructor(private readonly labs: GuidanceLabsService) {}
  @Get("catalog") catalog(
    @CurrentUser() u: AuthUser,
    @Query() query: Record<string, string>,
  ) {
    return this.labs.catalog(u.id, labListQuery(query));
  }
  @Get("attempts") history(
    @CurrentUser() u: AuthUser,
    @Query() query: Record<string, string>,
  ) {
    return this.labs.history(u.id, labListQuery(query));
  }
  @Post("attempts") create(@CurrentUser() u: AuthUser, @Body() raw: unknown) {
    return this.labs.createAttempt(
      u.id,
      parse(z.object({ labId: z.string().uuid() }).strict(), raw).labId,
    );
  }
  @Get("attempts/:id") get(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.labs.getAttempt(u.id, id);
  }
  @Put("attempts/:id") save(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    const b = parse(z.object({ revision, payload: z.unknown() }).strict(), raw);
    return this.labs.saveAttempt(u.id, id, b.revision, b.payload);
  }
  @Post("attempts/:id/submit") submit(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    return this.labs.submit(u.id, id, parse(revisionOnly, raw).revision);
  }
  @Post("attempts/:id/revise") revise(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    parse(z.object({}).strict(), raw);
    return this.labs.revise(u.id, id);
  }
  @Post("attempts/:id/archive") archive(
    @CurrentUser() u: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() raw: unknown,
  ) {
    const b = parse(
      z.object({ revision, archived: z.boolean() }).strict(),
      raw,
    );
    return this.labs.archive(u.id, id, b.revision, b.archived);
  }
}
