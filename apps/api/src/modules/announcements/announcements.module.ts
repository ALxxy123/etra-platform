import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { AnnouncementDispatcher } from './announcement.dispatcher';
import { AnnouncementsController } from './announcements.controller';
import { AnnouncementsService } from './announcements.service';

@Module({
  // بطاقة المعسكر المروَّج تُبنى من `BootcampsService` — الحالة والمقاعد
  // المحسوبة نفسها التي تعرضها صفحة المعسكر.
  imports: [CoursesModule],
  controllers: [AnnouncementsController],
  providers: [AnnouncementsService, AnnouncementDispatcher],
  exports: [AnnouncementsService],
})
export class AnnouncementsModule {}
