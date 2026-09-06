import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { LessonVideosModule } from '../lesson-videos/lesson-videos.module';
import { ContentController } from './content.controller';
import { ContentService } from './content.service';

@Module({
  imports: [CoursesModule, LessonVideosModule],
  controllers: [ContentController],
  providers: [ContentService],
  exports: [ContentService],
})
export class ContentModule {}
