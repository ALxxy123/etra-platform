import { createZodDto } from 'nestjs-zod';
import {
  learningReportQuerySchema,
  mentorEarningsQuerySchema,
  mentorPayoutsQuerySchema,
  mentorSalesQuerySchema,
  reportRangeSchema,
  topCoursesQuerySchema,
} from '@etra/validators';

export class ReportRangeDto extends createZodDto(reportRangeSchema) {}
export class TopCoursesQueryDto extends createZodDto(topCoursesQuerySchema) {}
export class LearningReportQueryDto extends createZodDto(
  learningReportQuerySchema,
) {}
export class MentorEarningsQueryDto extends createZodDto(
  mentorEarningsQuerySchema,
) {}
export class MentorPayoutsQueryDto extends createZodDto(
  mentorPayoutsQuerySchema,
) {}
export class MentorSalesQueryDto extends createZodDto(mentorSalesQuerySchema) {}
