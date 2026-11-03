import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SettingsModule } from '../settings/settings.module';
import { StorageModule } from '../storage/storage.module';
import { LessonVideosController } from './lesson-videos.controller';
import { LessonVideosService } from './lesson-videos.service';

@Module({
  imports: [CoursesModule, StorageModule, SettingsModule, NotificationsModule],
  controllers: [LessonVideosController],
  providers: [LessonVideosService],
  // `ContentModule` ينادي `purgeLessonVideos` عند حذف الدرس.
  exports: [LessonVideosService],
})
export class LessonVideosModule {}
