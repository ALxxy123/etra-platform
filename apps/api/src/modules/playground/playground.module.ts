import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { PlaygroundController } from './playground.controller';
import { PlaygroundService } from './playground.service';

@Module({
  // CourseAccessService يقرّر إن كان الطالب يملك وصولاً لدرس المقتطف
  imports: [CoursesModule],
  controllers: [PlaygroundController],
  providers: [PlaygroundService],
})
export class PlaygroundModule {}
