import { Module } from '@nestjs/common';
import { GuidancePackagesModule } from '../packages/guidance-packages.module';
import { GuidanceSubscriptionActionsService } from './subscription-actions.service';
import { GuidanceAdminSubscriptionRequestsController, GuidanceStudentSubscriptionRequestsController } from './subscription-actions.controller';

@Module({
  imports: [GuidancePackagesModule],
  controllers: [GuidanceAdminSubscriptionRequestsController, GuidanceStudentSubscriptionRequestsController],
  providers: [GuidanceSubscriptionActionsService],
})
export class GuidanceSubscriptionActionsModule {}
