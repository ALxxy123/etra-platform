import { Module } from '@nestjs/common';
import { GuidancePackagesModule } from '../packages/guidance-packages.module';
import { GuidanceAccessGrantsController } from './access-grants.controller';
import { GuidanceAccessGrantsService } from './access-grants.service';
import { GuidanceSetupService } from './setup.service';

@Module({
  imports: [GuidancePackagesModule],
  controllers: [GuidanceAccessGrantsController],
  providers: [GuidanceAccessGrantsService, GuidanceSetupService],
  exports: [GuidanceAccessGrantsService],
})
export class GuidanceAccessGrantsModule {}
