import { Module } from '@nestjs/common';
import { GuidanceIntroController, GuidanceIntroStaffController } from './intro.controller';
import { GUIDANCE_INTRO_REPOSITORY } from './intro.repository';
import { GuidanceIntroPrismaRepository } from './intro.prisma.repository';
import { GuidanceIntroService } from './intro.service';

@Module({
  controllers: [GuidanceIntroController, GuidanceIntroStaffController],
  providers: [
    GuidanceIntroService,
    { provide: GUIDANCE_INTRO_REPOSITORY, useClass: GuidanceIntroPrismaRepository },
  ],
  exports: [GuidanceIntroService],
})
export class GuidanceIntroModule {}
