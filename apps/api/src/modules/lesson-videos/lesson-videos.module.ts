import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SettingsModule } from '../settings/settings.module';
import { StorageModule } from '../storage/storage.module';
import { LessonVideoAdminService } from './admin/lesson-video-admin.service';
import { LessonVideosController } from './lesson-videos.controller';
import { LessonVideosService } from './lesson-videos.service';
import { LessonVideoPlaybackService } from './playback/lesson-video-playback.service';
import { LessonVideoStreamController } from './playback/lesson-video-stream.controller';
import { LessonPreviewController } from './playback/lesson-preview.controller';
import { CranlS3VideoStore } from './storage/cranl-s3.store';
import { VIDEO_OBJECT_STORE } from './storage/video-object-store';
import { CranlUploadsService } from './upload/cranl-uploads.service';
import { LessonVideoThumbnailService } from './upload/thumbnail.service';

@Module({
  imports: [CoursesModule, StorageModule, SettingsModule, NotificationsModule],
  controllers: [
    LessonVideosController,
    LessonVideoStreamController,
    LessonPreviewController,
  ],
  providers: [
    LessonVideosService,
    CranlUploadsService,
    LessonVideoThumbnailService,
    LessonVideoPlaybackService,
    LessonVideoAdminService,
    // الحاوية الخاصة للمقاطع — منفصلة عن `FILE_STORAGE` (R2 المرفقات العامة).
    { provide: VIDEO_OBJECT_STORE, useFactory: () => new CranlS3VideoStore(process.env) },
  ],
  // `ContentModule` ينادي `purgeLessonVideos` عند حذف الدرس.
  exports: [LessonVideosService],
})
export class LessonVideosModule {}
