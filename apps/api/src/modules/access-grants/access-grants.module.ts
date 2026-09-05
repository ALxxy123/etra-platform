import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { EnrollmentsModule } from '../enrollments/enrollments.module';
import { AccessGrantsController } from './access-grants.controller';
import { AccessGrantsService } from './access-grants.service';

/**
 * المقاعد الممنوحة — وحدة مستقلّة عن `PaymentsModule` عمداً: المنحة ليست
 * دفعة، ووضعُها تحت المدفوعات كان سيغري بإنشاء دفعة صفرية لها.
 *
 * `NotificationsModule` عام (`@Global`) فلا يُستورد هنا.
 */
@Module({
  imports: [EnrollmentsModule, CoursesModule],
  controllers: [AccessGrantsController],
  providers: [AccessGrantsService],
  exports: [AccessGrantsService],
})
export class AccessGrantsModule {}
