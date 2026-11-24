import { Module } from "@nestjs/common";
import { NetworkLabsController } from "./network-labs.controller";
import { NetworkLabsService } from "./network-labs.service";
import { NetworkLabStudioService } from './network-lab-studio.service';
import { NetworkLabStudioController } from './network-lab-studio.controller';
import { NetworkLiveController } from './network-live.controller';
import { NetworkLiveService } from './network-live.service';
import { NetworkLiveRuntime } from './network-live.runtime';
@Module({
  controllers: [NetworkLabsController, NetworkLabStudioController, NetworkLiveController],
  providers: [NetworkLabsService, NetworkLabStudioService, NetworkLiveService, NetworkLiveRuntime],
  exports: [NetworkLabsService],
})
export class NetworkLabsModule {}
