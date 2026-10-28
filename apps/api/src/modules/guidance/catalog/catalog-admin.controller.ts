import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { GuidanceCatalogService } from './catalog.service';
import { GuidanceDomainsService } from './domains.service';
import {
  CreateGuidanceDomainDto,
  UpdateGuidanceDomainDto,
  CreateGuidanceSkillDto,
  CreateGuidanceTrackDto,
  GuidanceReasonDto,
  GuidanceVersionContentDto,
  GuidanceVersionTransitionDto,
  UpdateGuidanceSkillDto,
  UpdateGuidanceTrackDto,
} from './dto/catalog.dto';

/**
 * إدارة كتالوج الإرشاد — للأدمن بصلاحية `guidance:manage`.
 * خلف مفتاح الإيقاف العام: المفتاح المطفأ يردّ 404 هنا للأدمن أيضاً.
 */
@GuidanceFeature()
@ApiTags('guidance-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MANAGE)
@Controller('guidance/admin')
export class GuidanceCatalogAdminController {
  constructor(private readonly catalog: GuidanceCatalogService, private readonly domains: GuidanceDomainsService) {}

  @Get('domains')
  listDomains() { return this.domains.list(); }

  @Post('domains')
  createDomain(@Body() dto: CreateGuidanceDomainDto, @CurrentUser('id') actorId: string) { return this.domains.create(dto, actorId); }

  @Patch('domains/:id')
  updateDomain(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateGuidanceDomainDto, @CurrentUser('id') actorId: string) { return this.domains.update(id, dto, actorId); }

  @Post('domains/:id/archive')
  archiveDomain(@Param('id', ParseUUIDPipe) id: string, @Body() dto: GuidanceReasonDto, @CurrentUser('id') actorId: string) { return this.domains.archive(id, dto.reason, actorId); }

  // ─────────────────────────────── المسارات ───────────────────────────────

  @Get('tracks')
  listTracks() {
    return this.catalog.listTracks();
  }

  @Post('tracks')
  createTrack(@Body() dto: CreateGuidanceTrackDto, @CurrentUser('id') actorId: string) {
    return this.catalog.createTrack(dto, actorId);
  }

  @Get('tracks/:id')
  getTrack(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.getTrack(id);
  }

  @Patch('tracks/:id')
  updateTrack(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGuidanceTrackDto,
    @CurrentUser('id') actorId: string,
  ) {
    return this.catalog.updateTrack(id, dto, actorId);
  }

  @Post('tracks/:id/archive')
  @HttpCode(HttpStatus.NO_CONTENT)
  archiveTrack(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GuidanceReasonDto,
    @CurrentUser('id') actorId: string,
  ) {
    return this.catalog.archiveTrack(id, dto.reason, actorId);
  }

  @Post('tracks/:id/versions')
  createNextVersion(@Param('id', ParseUUIDPipe) id: string, @CurrentUser('id') actorId: string) {
    return this.catalog.createNextVersion(id, actorId);
  }

  // ─────────────────────────────── الإصدارات ───────────────────────────────

  @Get('versions/:id')
  getVersion(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.getVersion(id);
  }

  @Put('versions/:id/content')
  saveContent(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GuidanceVersionContentDto,
    @CurrentUser('id') actorId: string,
  ) {
    return this.catalog.saveContent(id, dto, actorId);
  }

  @Post('versions/:id/transition')
  @HttpCode(HttpStatus.OK)
  transition(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GuidanceVersionTransitionDto,
    @CurrentUser('id') actorId: string,
  ) {
    return this.catalog.transition(id, dto, actorId);
  }

  // ─────────────────────────────── المهارات ───────────────────────────────

  @Get('skills')
  listSkills() {
    return this.catalog.listSkills();
  }

  @Post('skills')
  createSkill(@Body() dto: CreateGuidanceSkillDto, @CurrentUser('id') actorId: string) {
    return this.catalog.createSkill(dto, actorId);
  }

  @Patch('skills/:id')
  updateSkill(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGuidanceSkillDto,
    @CurrentUser('id') actorId: string,
  ) {
    return this.catalog.updateSkill(id, dto, actorId);
  }

  @Post('skills/:id/archive')
  @HttpCode(HttpStatus.NO_CONTENT)
  archiveSkill(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GuidanceReasonDto,
    @CurrentUser('id') actorId: string,
  ) {
    return this.catalog.archiveSkill(id, dto.reason, actorId);
  }

  // ─────────────────────────────── التدقيق ───────────────────────────────

  @Get('audit')
  listAudit(
    @Query('entityType') entityType: string,
    @Query('entityId', ParseUUIDPipe) entityId: string,
  ) {
    return this.catalog.listAudit(entityType, entityId);
  }
}
