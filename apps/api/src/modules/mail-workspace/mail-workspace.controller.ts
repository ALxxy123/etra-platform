import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ROLES } from "@etra/constants";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import {
  MailDraftDto,
  MailDeleteDto,
  MailListDto,
  MailSendDto,
  MailUpdateDto,
  MailTestDto,
} from "./mail-workspace.dto";
import { MailWorkspaceService } from "./mail-workspace.service";

@Roles(ROLES.ADMIN)
@Controller("mail-workspace")
export class MailWorkspaceController {
  constructor(private readonly service: MailWorkspaceService) {}
  @Get("settings") settings() {
    return this.service.settings();
  }
  @Get() list(@Query() query: MailListDto) {
    return this.service.list(query);
  }
  @Post("preview") preview(@Body() body: MailDraftDto) {
    return this.service.preview(body);
  }
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post("test")
  test(@Body() body: MailTestDto) {
    return this.service.test(body.draft, body.email);
  }
  @Post() create(
    @CurrentUser("id") adminId: string,
    @Body() body: MailDraftDto,
  ) {
    return this.service.create(adminId, body);
  }
  @Get(":id") get(@Param("id", ParseUUIDPipe) id: string) {
    return this.service.get(id);
  }
  @Patch(":id") update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: MailUpdateDto,
  ) {
    return this.service.update(id, body.draft, body.revision);
  }
  @Delete(":id") remove(
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: MailDeleteDto,
  ) {
    return this.service.remove(id, query.revision);
  }
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post(":id/send")
  send(@Param("id", ParseUUIDPipe) id: string, @Body() body: MailSendDto) {
    return this.service.queue(id, body.revision);
  }
}
