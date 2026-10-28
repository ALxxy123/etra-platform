import { createZodDto } from 'nestjs-zod';
import {
  assignGuidanceProjectSchema,
  grantGuidanceProjectCycleSchema,
  recordGuidanceDefenseSchema,
  reviewGuidanceProjectSchema,
  submitGuidanceProjectSchema,
} from '@etra/validators';

export class AssignGuidanceProjectDto extends createZodDto(assignGuidanceProjectSchema) {}
export class SubmitGuidanceProjectDto extends createZodDto(submitGuidanceProjectSchema) {}
export class ReviewGuidanceProjectDto extends createZodDto(reviewGuidanceProjectSchema) {}
export class RecordGuidanceDefenseDto extends createZodDto(recordGuidanceDefenseSchema) {}
export class GrantGuidanceProjectCycleDto extends createZodDto(grantGuidanceProjectCycleSchema) {}
