import { Module } from "@nestjs/common";
import { GuidanceLabsService } from "./guidance-labs.service";
import {
  GuidanceLabsController,
  GuidanceLabsStudioController,
} from "./guidance-labs.controller";
@Module({
  controllers: [GuidanceLabsController, GuidanceLabsStudioController],
  providers: [GuidanceLabsService],
})
export class GuidanceLabsModule {}
