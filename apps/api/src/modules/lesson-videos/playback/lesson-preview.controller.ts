import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../../common/decorators/public.decorator';
import { CourseAccessService } from '../../courses/course-access.service';
import { StorageService } from '../../storage/storage.service';
import { LessonVideoPlaybackService } from './lesson-video-playback.service';

/** مصدر المقطع كما تحتاجه الواجهة لتختار مشغّلها — لا معرّفات تخزين. */
export type PreviewVideoKind = 'platform' | 'bunny' | 'url' | null;

export interface PublicLessonPreview {
  lesson: {
    id: string;
    title: string;
    description: string | null;
    type: string;
    durationSeconds: number;
    /** نصّ الدرس النصّي؛ `null` لغيره. */
    content: string | null;
  };
  course: { slug: string; title: string };
  video: PreviewVideoKind;
  /** رابط خارجي (يوتيوب مثلاً) حين `video === 'url'` فقط. */
  videoUrl: string | null;
}

/**
 * درس المعاينة المجانية لزائر **بلا حساب** — من صفحة المعسكر العامة.
 *
 * المرشد يعلّم الدرس «معاينة مجانية» من محرّر المحتوى، وكان ذلك لا يعمل إلا
 * لمن سجّل الدخول، فيُطلب من الزائر حساب قبل أن يرى ما وُعد أنه مجاني.
 *
 * كل مسار هنا يمرّ بـ`findPublicPreviewLesson`: درسٌ غير معلَّم أو في معسكر
 * غير منشور يردّ ٤٠٤. ولا تُعاد مرفقات الدرس ولا واجباته — المعاينة مشاهدة.
 * محدودة المعدّل: الجلسة تولّد روابط موقّعة، وهي بلا حساب يُحاسَب.
 */
@ApiTags('lesson-previews')
@Public()
@Throttle({ default: { ttl: 60_000, limit: 30 } })
@Controller('lesson-previews')
export class LessonPreviewController {
  constructor(
    private readonly access: CourseAccessService,
    private readonly playback: LessonVideoPlaybackService,
    private readonly storage: StorageService,
  ) {}

  @Get(':lessonId')
  async preview(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
  ): Promise<PublicLessonPreview> {
    const lesson = await this.access.findPublicPreviewLesson(lessonId);
    const video: PreviewVideoKind = lesson.videoUploadId
      ? 'platform'
      : lesson.bunnyVideoId
        ? 'bunny'
        : lesson.videoUrl
          ? 'url'
          : null;
    return {
      lesson: {
        id: lesson.id,
        title: lesson.title,
        description: lesson.description,
        type: lesson.type,
        durationSeconds: lesson.durationSeconds,
        content: lesson.type === 'TEXT' ? lesson.content : null,
      },
      course: {
        slug: lesson.module.course.slug,
        title: lesson.module.course.title,
      },
      video,
      videoUrl: video === 'url' ? lesson.videoUrl : null,
    };
  }

  @Post(':lessonId/playback-session')
  @HttpCode(HttpStatus.OK)
  playbackSession(@Param('lessonId', ParseUUIDPipe) lessonId: string) {
    return this.playback.previewSession(lessonId);
  }

  @Get(':lessonId/bunny-playback')
  bunnyPlayback(@Param('lessonId', ParseUUIDPipe) lessonId: string) {
    return this.storage.getPreviewVideoPlaybackUrl(lessonId);
  }
}
