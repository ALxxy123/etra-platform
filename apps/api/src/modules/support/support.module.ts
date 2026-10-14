import { Module } from "@nestjs/common";
import { SupportController } from "./support.controller";
import { SupportService } from "./support.service";
import { SupportRequesterService } from "./support-requester.service";

@Module({
  controllers: [SupportController],
  providers: [SupportService, SupportRequesterService],
  exports: [SupportService],
})
export class SupportModule {}
