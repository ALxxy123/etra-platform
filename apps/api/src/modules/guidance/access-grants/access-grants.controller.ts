import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import {
  CreateGuidanceAccessGrantDto,
  ExtendGuidanceAccessGrantDto,
  RevokeGuidanceAccessGrantDto,
  UpdateGuidanceTrackLaunchDto,
} from './access-grants.dto';
import { GuidanceAccessGrantsService } from './access-grants.service';
import { GuidanceSetupService } from './setup.service';

@GuidanceFeature()
@ApiTags('guidance-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MANAGE)
@Controller('guidance/admin')
export class GuidanceAccessGrantsController {
  constructor(private readonly grants: GuidanceAccessGrantsService, private readonly setupStatus: GuidanceSetupService) {}

  /** The private-trial checklist; read-only and reachable while the switch is off. */
  @Get('setup')
  setup() { return this.setupStatus.status(); }

  @Get('access-grants')
  list() { return this.grants.list(); }

  @Get('access-grants/candidates')
  candidates(@Query('q') query?: string) { return this.grants.candidates(query ?? ''); }

  @Get('access-grants/options')
  options() { return this.grants.options(); }

  @Post('access-grants')
  create(@CurrentUser('id') actorId: string, @Body() input: CreateGuidanceAccessGrantDto) {
    return this.grants.create(actorId, input);
  }

  @Patch('access-grants/:id/extend')
  extend(@CurrentUser('id') actorId: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: ExtendGuidanceAccessGrantDto) {
    return this.grants.extend(actorId, id, input);
  }

  @Post('access-grants/:id/revoke')
  revoke(@CurrentUser('id') actorId: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: RevokeGuidanceAccessGrantDto) {
    return this.grants.revoke(actorId, id, input.reason);
  }

  @Put('tracks/:id/launch')
  launch(@CurrentUser('id') actorId: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: UpdateGuidanceTrackLaunchDto) {
    return this.grants.updateLaunch(actorId, id, input);
  }
}
