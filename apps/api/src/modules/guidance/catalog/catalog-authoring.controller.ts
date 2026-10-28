import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { GuidanceVersionContentDto } from './dto/catalog.dto';
import { GuidanceCatalogAuthoringService } from './catalog-authoring.service';

@GuidanceFeature()
@ApiTags('guidance-mentor')
@ApiBearerAuth()
@Roles(ROLES.MENTOR)
@Permissions(PERMISSIONS.GUIDANCE_MENTOR)
@Controller('guidance/mentor/content')
export class GuidanceCatalogAuthoringController {
  constructor(private readonly authoring: GuidanceCatalogAuthoringService) {}

  @Get('tracks')
  tracks(@CurrentUser('id') userId: string) { return this.authoring.tracks(userId); }

  @Get('skills')
  skills(@CurrentUser('id') userId: string) { return this.authoring.skills(userId); }

  @Get('versions/:id')
  version(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) { return this.authoring.version(userId, id); }

  @Post('tracks/:id/versions')
  createVersion(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) { return this.authoring.createVersion(userId, id); }

  @Put('versions/:id/content')
  save(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: GuidanceVersionContentDto) { return this.authoring.save(userId, id, dto); }

  @Post('versions/:id/submit')
  submit(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) { return this.authoring.submit(userId, id); }
}
