import { createZodDto } from 'nestjs-zod';
import { reportRangeSchema, topCoursesQuerySchema } from '@etra/validators';

export class ReportRangeDto extends createZodDto(reportRangeSchema) {}
export class TopCoursesQueryDto extends createZodDto(topCoursesQuerySchema) {}
