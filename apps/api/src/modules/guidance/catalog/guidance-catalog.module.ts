import { Module } from '@nestjs/common';
import { GuidanceCatalogAdminController } from './catalog-admin.controller';
import { GuidanceCatalogPublicController } from './catalog-public.controller';
import { GUIDANCE_CATALOG_REPOSITORY } from './catalog.repository';
import { GuidanceCatalogPrismaRepository } from './catalog.prisma.repository';
import { GuidanceCatalogService } from './catalog.service';

@Module({
  controllers: [GuidanceCatalogAdminController, GuidanceCatalogPublicController],
  providers: [
    GuidanceCatalogService,
    { provide: GUIDANCE_CATALOG_REPOSITORY, useClass: GuidanceCatalogPrismaRepository },
  ],
  exports: [GuidanceCatalogService],
})
export class GuidanceCatalogModule {}
