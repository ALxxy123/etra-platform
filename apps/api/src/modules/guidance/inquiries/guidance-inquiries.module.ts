import { Module } from '@nestjs/common';
import {
  GuidanceAdminInquiriesController,
  GuidanceMentorInquiriesController,
  GuidanceStudentInquiriesController,
} from './inquiries.controller';
import { GUIDANCE_INQUIRIES_REPOSITORY } from './inquiries.repository';
import { GuidanceInquiriesPrismaRepository } from './inquiries.prisma.repository';
import { GuidanceInquiryScheduler } from './inquiries.scheduler';
import { GuidanceInquiriesService } from './inquiries.service';

/** أسئلة الطالب لمرشده بمستوى خدمة معلن بساعات العمل، وتصعيدها قبل تجاوز المهلة. */
@Module({
  controllers: [GuidanceStudentInquiriesController, GuidanceMentorInquiriesController, GuidanceAdminInquiriesController],
  providers: [
    GuidanceInquiriesService,
    GuidanceInquiryScheduler,
    { provide: GUIDANCE_INQUIRIES_REPOSITORY, useClass: GuidanceInquiriesPrismaRepository },
  ],
  exports: [GuidanceInquiryScheduler],
})
export class GuidanceInquiriesModule {}
