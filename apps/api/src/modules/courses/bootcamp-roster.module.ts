import { Module } from '@nestjs/common';
import { BootcampRosterService } from './bootcamp-roster.service';

/**
 * وحدة صغيرة تعتمد `PrismaService` وحده.
 *
 * مقصودة الانفصال عن `CoursesModule`: يحتاجها `EnrollmentsModule` (عند
 * التسجيل والاسترداد) و`SessionsModule` (عند إنشاء الجلسة)، وتمريرها عبر
 * `CoursesModule` يجرّ معه `BootcampsService` الذي يعتمد الإشعارات، فتنشأ
 * دورة اعتماد مع `PaymentsModule`.
 */
@Module({
  providers: [BootcampRosterService],
  exports: [BootcampRosterService],
})
export class BootcampRosterModule {}
