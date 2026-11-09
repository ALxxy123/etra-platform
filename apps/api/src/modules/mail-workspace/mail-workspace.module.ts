import { Module } from "@nestjs/common";
import { MailWorkspaceController } from "./mail-workspace.controller";
import { MailWorkspaceService } from "./mail-workspace.service";
import { MailWorkspaceDispatcher } from "./mail-workspace.dispatcher";

@Module({
  controllers: [MailWorkspaceController],
  providers: [MailWorkspaceService, MailWorkspaceDispatcher],
})
export class MailWorkspaceModule {}
