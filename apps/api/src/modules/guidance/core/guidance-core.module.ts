import { Global, Module } from '@nestjs/common';
import { GuidanceAvailabilityController } from './guidance-availability.controller';
import { GuidanceAvailabilityService } from './guidance-availability.service';
import { GuidanceKillSwitchGuard } from './guidance-kill-switch.guard';

/**
 * نواة الإرشاد: الإتاحة ومفتاح الإيقاف. عامة لأن الحارس يُسجَّل في
 * `app.module.ts` كحارس عام ويحتاج خدمة الإتاحة من هناك.
 */
@Global()
@Module({
  controllers: [GuidanceAvailabilityController],
  providers: [GuidanceAvailabilityService, GuidanceKillSwitchGuard],
  exports: [GuidanceAvailabilityService, GuidanceKillSwitchGuard],
})
export class GuidanceCoreModule {}
