import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../../common/decorators/public.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { GuidanceCatalogService } from './catalog.service';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { GuidanceAccessService, type GuidanceActor } from '../core/guidance-access.service';

/**
 * المسارات المنشورة كما يراها الزائر: العنوان والمستويات والمهارات وعناوين
 * المراحل ومخرجاتها — بلا خبرة المرشد ولا نصوص التعلّم ولا التحديات.
 */
@GuidanceFeature()
@ApiTags('guidance')
@Controller('guidance/tracks')
export class GuidanceCatalogPublicController {
  constructor(private readonly catalog: GuidanceCatalogService, private readonly access: GuidanceAccessService) {}

  @Public()
  @Get()
  async list(@CurrentUser() actor?: GuidanceActor) {
    return this.catalog.listPublished(await this.access.visibleTrackIds(actor));
  }

  @Public()
  @Get(':slug')
  async get(@Param('slug') slug: string, @CurrentUser() actor?: GuidanceActor) {
    return this.catalog.getPublished(slug, await this.access.visibleTrackIds(actor));
  }
}
