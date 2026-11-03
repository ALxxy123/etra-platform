import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequestUploadDto, ReviewUploadDto } from './dto/lesson-videos.dto';
import { LessonVideosService } from './lesson-videos.service';

/**
 * رفع مقاطع الدروس عبر المنصة ومراجعتها.
 *
 * ### ترتيب التصريح
 *
 * `admin/*` و`mine` قبل أي مسار بمعامل، وإلا ابتلعهما `:id`.
 */
@ApiTags('lesson-videos')
@ApiBearerAuth()
@Controller('lesson-videos')
export class LessonVideosController {
  constructor(private readonly service: LessonVideosService) {}

  // ──────────────────────────────── الإدارة ────────────────────────────────

  @Roles(ROLES.ADMIN)
  @Get('admin/pending')
  pending() {
    return this.service.listPending();
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/:id/preview')
  preview(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.previewUrl(id);
  }

  @Roles(ROLES.ADMIN)
  @Post('admin/:id/approve')
  @HttpCode(HttpStatus.OK)
  approve(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.approve(user, id);
  }

  @Roles(ROLES.ADMIN)
  @Post('admin/:id/reject')
  @HttpCode(HttpStatus.OK)
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewUploadDto,
  ) {
    return this.service.reject(user, id, dto.note);
  }

  // ───────────────────────────── مسارات المؤلِّف ─────────────────────────────

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get('availability')
  availability(@CurrentUser() user: AuthUser) {
    return this.service.availability(user);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get('mine')
  mine(@CurrentUser() user: AuthUser, @Query('lessonId') lessonId?: string) {
    return this.service.listMine(user, lessonId);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post('upload')
  requestUpload(@CurrentUser() user: AuthUser, @Body() dto: RequestUploadDto) {
    return this.service.requestUpload(user, dto);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  complete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.completeUpload(user, id);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Delete(':id')
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.cancelUpload(user, id);
  }
}
