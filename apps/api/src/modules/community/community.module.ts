import { Module } from '@nestjs/common';
import { CommunityController } from './community.controller';
import { CommunityService } from './community.service';
import { COMMUNITY_REPOSITORY } from './community.repository';
import { PrismaCommunityRepository } from './community.prisma.repository';

@Module({
  controllers: [CommunityController],
  providers: [
    CommunityService,
    { provide: COMMUNITY_REPOSITORY, useClass: PrismaCommunityRepository },
  ],
  exports: [CommunityService],
})
export class CommunityModule {}
