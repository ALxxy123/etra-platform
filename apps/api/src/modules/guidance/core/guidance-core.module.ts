import { Global, Module } from '@nestjs/common';
import { GuidanceAvailabilityController } from './guidance-availability.controller';
import { GuidanceAvailabilityService } from './guidance-availability.service';
import { GuidanceKillSwitchGuard } from './guidance-kill-switch.guard';
import { GuidanceAccessService } from './guidance-access.service';
import { GuidanceAccessGuard } from './guidance-access.guard';

/**
 * نواة الإرشاد: الإتاحة ومفتاح الإيقاف. عامة لأن الحارس يُسجَّل في
 * `app.module.ts` كحارس عام ويحتاج خدمة الإتاحة من هناك.
 */
@Global()
@Module({
  controllers: [GuidanceAvailabilityController],
  providers: [GuidanceAvailabilityService, GuidanceKillSwitchGuard, GuidanceAccessService, GuidanceAccessGuard],
  exports: [GuidanceAvailabilityService, GuidanceKillSwitchGuard, GuidanceAccessService, GuidanceAccessGuard],
})
export class GuidanceCoreModule {}
