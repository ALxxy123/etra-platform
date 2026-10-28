import { Module } from '@nestjs/common';
import { GuidanceDomainsService } from './domains.service';
import { GuidanceCatalogAuthoringService } from './catalog-authoring.service';
import { GuidanceCatalogAuthoringController } from './catalog-authoring.controller';
import { GuidanceCatalogAdminController } from './catalog-admin.controller';
import { GuidanceCatalogPublicController } from './catalog-public.controller';
import { GUIDANCE_CATALOG_REPOSITORY } from './catalog.repository';
import { GuidanceCatalogPrismaRepository } from './catalog.prisma.repository';
import { GuidanceCatalogService } from './catalog.service';

@Module({
  controllers: [GuidanceCatalogAdminController, GuidanceCatalogPublicController, GuidanceCatalogAuthoringController],
  providers: [
    GuidanceCatalogService,
    GuidanceDomainsService,
    GuidanceCatalogAuthoringService,
    { provide: GUIDANCE_CATALOG_REPOSITORY, useClass: GuidanceCatalogPrismaRepository },
  ],
  exports: [GuidanceCatalogService],
})
export class GuidanceCatalogModule {}
