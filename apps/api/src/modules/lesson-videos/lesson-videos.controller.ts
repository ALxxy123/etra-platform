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
import { Throttle } from '@nestjs/throttler';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { LessonVideoAdminService } from './admin/lesson-video-admin.service';
import {
  AdminVideoListDto,
  PartUrlsDto,
  PlaybackSessionDto,
  RequestUploadDto,
  ReviewUploadDto,
  SubtitleFinalizeDto,
  SubtitleUploadDto,
  ThumbnailUploadDto,
  ThumbnailFinalizeDto,
} from './dto/lesson-videos.dto';
import { LessonVideosService } from './lesson-videos.service';
import { LessonVideoPlaybackService } from './playback/lesson-video-playback.service';
import { CranlUploadsService } from './upload/cranl-uploads.service';
import { LessonVideoThumbnailService } from './upload/thumbnail.service';

/**
 * رفع مقاطع الدروس عبر المنصة ومراجعتها ومشاهدتها.
 *
 * ### ترتيب التصريح
 *
 * `admin/*` و`mine` و`playback-session` قبل أي مسار بمعامل، وإلا ابتلعها `:id`.
 * وقوائم HLS نفسها في `LessonVideoStreamController` (بلا حارس JWT).
 */
@ApiTags('lesson-videos')
@ApiBearerAuth()
@Controller('lesson-videos')
export class LessonVideosController {
  constructor(
    private readonly service: LessonVideosService,
    private readonly admin: LessonVideoAdminService,
    private readonly playback: LessonVideoPlaybackService,
    private readonly uploads: CranlUploadsService,
    private readonly thumbnails: LessonVideoThumbnailService,
  ) {}

  // ──────────────────────────────── الإدارة ────────────────────────────────

  @Roles(ROLES.ADMIN)
  @Get('admin/pending')
  pending() {
    return this.service.listPending();
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/videos')
  videos(@Query() query: AdminVideoListDto) {
    return this.admin.list(query);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/stats')
  stats() {
    return this.admin.stats();
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/health')
  health() {
    return this.admin.health();
  }

  /** مقاطع دروس معسكرٍ واحد — للرفع نيابةً عن مرشده. */
  @Roles(ROLES.ADMIN)
  @Get('admin/courses/:courseId')
  courseLessons(@Param('courseId', ParseUUIDPipe) courseId: string) {
    return this.admin.courseLessons(courseId);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/:id/preview')
  preview(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.previewUrl(user, id);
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

  @Roles(ROLES.ADMIN)
  @Post('admin/:id/retry-processing')
  @HttpCode(HttpStatus.OK)
  adminRetry(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.retryProcessing(user, id);
  }

  // ───────────────────────────── مشاهدة الطالب ─────────────────────────────

  /**
   * جلسة مشاهدة درس — لكل مستخدم مصادَق؛ الصلاحية تُفحص على الدرس نفسه.
   * محدودة المعدّل: الجلسة تولّد روابط موقّعة، وطلبها بلا حدّ يجعلها أداة كشط.
   */
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Post('playback-session')
  @HttpCode(HttpStatus.OK)
  playbackSession(@CurrentUser() user: AuthUser, @Body() dto: PlaybackSessionDto) {
    return this.playback.lessonSession(user, dto.lessonId);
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

  /** المقطع المعروض الآن في الدرس ومن رفعه — المرشد يرى ما رفعته الإدارة عنه. */
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get('lessons/:lessonId/current')
  currentForLesson(
    @CurrentUser() user: AuthUser,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
  ) {
    return this.service.currentForLesson(user, lessonId);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('upload')
  requestUpload(@CurrentUser() user: AuthUser, @Body() dto: RequestUploadDto) {
    return this.service.requestUpload(user, dto);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Post(':id/parts')
  @HttpCode(HttpStatus.OK)
  partUrls(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PartUrlsDto,
  ) {
    return this.service.partUrls(user, id, dto.partNumbers);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get(':id/parts')
  uploadedParts(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.uploadedParts(user, id);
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
  @Post(':id/retry-processing')
  @HttpCode(HttpStatus.OK)
  retry(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.retryProcessing(user, id);
  }

  /** معاينة المرشد لرفعته بعد المعالجة — قبل أن يراها الأدمن أو الطلاب. */
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get(':id/preview')
  ownPreview(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.playback.reviewSession(user, id);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Throttle({ default: { ttl: 60_000, limit: 8 } })
  @Post(':id/thumbnail/upload')
  @HttpCode(HttpStatus.OK)
  thumbnailUpload(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ThumbnailUploadDto,
  ) {
    return this.thumbnails.uploadUrl(user, id, dto);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Throttle({ default: { ttl: 60_000, limit: 8 } })
  @Post(':id/thumbnail/finalize')
  @HttpCode(HttpStatus.OK)
  thumbnailFinalize(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ThumbnailFinalizeDto,
  ) {
    return this.thumbnails.finalize(user, id, dto.token);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post(':id/subtitles/upload')
  @HttpCode(HttpStatus.OK)
  subtitleUpload(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubtitleUploadDto,
  ) {
    return this.uploads.subtitleUploadUrl(user, id, dto);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post(':id/subtitles/finalize')
  @HttpCode(HttpStatus.OK)
  subtitleFinalize(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubtitleFinalizeDto,
  ) {
    return this.uploads.finalizeSubtitle(user, id, dto);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Delete(':id/subtitles/:language')
  subtitleDelete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('language') language: string,
  ) {
    return this.uploads.deleteSubtitle(user, id, language);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Delete(':id')
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.cancelUpload(user, id);
  }
}
