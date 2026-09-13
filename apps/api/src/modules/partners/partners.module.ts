import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { PartnersController } from './partners.controller';
import { PrismaPartnersRepository } from './partners.prisma.repository';
import { PARTNERS_REPOSITORY } from './partners.repository';
import { PartnersService } from './partners.service';

/**
 * تستورد `CoursesModule` لصفحة الشريك (معسكراته بالعرض نفسه للمتجر)، ولا
 * تستوردها الدورات: التحقّق من الشركاء عند ربطهم بمعسكر يمرّ بمستودع الدورات.
 */
@Module({
  imports: [CoursesModule],
  controllers: [PartnersController],
  providers: [
    PartnersService,
    { provide: PARTNERS_REPOSITORY, useClass: PrismaPartnersRepository },
  ],
})
export class PartnersModule {}
