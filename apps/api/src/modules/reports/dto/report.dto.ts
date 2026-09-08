import { createZodDto } from 'nestjs-zod';
import {
  mentorEarningsQuerySchema,
  reportRangeSchema,
  topCoursesQuerySchema,
} from '@etra/validators';

export class ReportRangeDto extends createZodDto(reportRangeSchema) {}
export class TopCoursesQueryDto extends createZodDto(topCoursesQuerySchema) {}
export class MentorEarningsQueryDto extends createZodDto(
  mentorEarningsQuerySchema,
) {}
