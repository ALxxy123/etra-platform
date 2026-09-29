import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../../common/decorators/public.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { GuidanceCatalogService } from './catalog.service';

/**
 * المسارات المنشورة كما يراها الزائر: العنوان والمستويات والمهارات وعناوين
 * المراحل ومخرجاتها — بلا خبرة المرشد ولا نصوص التعلّم ولا التحديات.
 */
@GuidanceFeature()
@ApiTags('guidance')
@Controller('guidance/tracks')
export class GuidanceCatalogPublicController {
  constructor(private readonly catalog: GuidanceCatalogService) {}

  @Public()
  @Get()
  list() {
    return this.catalog.listPublished();
  }

  @Public()
  @Get(':slug')
  get(@Param('slug') slug: string) {
    return this.catalog.getPublished(slug);
  }
}
