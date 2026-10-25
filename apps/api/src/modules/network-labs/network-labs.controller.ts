import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ROLES } from "@etra/constants";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { NetworkLabsService } from "./network-labs.service";

@ApiTags("network-labs")
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Controller("network-labs")
export class NetworkLabsController {
  constructor(private readonly labs: NetworkLabsService) {}
  @Get("scenarios") scenarios(@CurrentUser('id') userId: string) {
    return this.labs.scenarios(userId);
  }
  @Get("attempts") list(@CurrentUser("id") userId: string) {
    return this.labs.list(userId);
  }
  @Post("attempts") create(
    @CurrentUser("id") userId: string,
    @Body() body: unknown,
  ) {
    return this.labs.create(userId, body);
  }
  @Get("attempts/:id") get(
    @CurrentUser("id") userId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.labs.get(userId, id);
  }
  @Get("attempts/:id/events") events(
    @CurrentUser("id") userId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.labs.events(userId, id);
  }
  @Get("attempts/:id/verify") verify(
    @CurrentUser("id") userId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.labs.verify(userId, id);
  }
  @Post("attempts/:id/commands") command(
    @CurrentUser("id") userId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.labs.mutate(userId, id, "command", body);
  }
  @Post("attempts/:id/reset") reset(
    @CurrentUser("id") userId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.labs.mutate(userId, id, "reset", body);
  }
  @Post("attempts/:id/submit") submit(
    @CurrentUser("id") userId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.labs.mutate(userId, id, "submit", body);
  }
}
