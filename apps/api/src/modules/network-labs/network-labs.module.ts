import { Module } from "@nestjs/common";
import { NetworkLabsController } from "./network-labs.controller";
import { NetworkLabsService } from "./network-labs.service";
import { NetworkLabStudioService } from './network-lab-studio.service';
import { NetworkLabStudioController } from './network-lab-studio.controller';
@Module({
  controllers: [NetworkLabsController, NetworkLabStudioController],
  providers: [NetworkLabsService, NetworkLabStudioService],
  exports: [NetworkLabsService],
})
export class NetworkLabsModule {}
