import { createZodDto } from 'nestjs-zod';
import {
  appealGuidanceReviewSchema,
  grantGuidanceAttemptSchema,
  resolveGuidanceAppealSchema,
  reviewGuidanceMilestoneSchema,
  submitGuidanceMilestoneSchema,
} from '@etra/validators';

export class SubmitGuidanceMilestoneDto extends createZodDto(submitGuidanceMilestoneSchema) {}
export class ReviewGuidanceMilestoneDto extends createZodDto(reviewGuidanceMilestoneSchema) {}
export class GrantGuidanceAttemptDto extends createZodDto(grantGuidanceAttemptSchema) {}
export class AppealGuidanceReviewDto extends createZodDto(appealGuidanceReviewSchema) {}
export class ResolveGuidanceAppealDto extends createZodDto(resolveGuidanceAppealSchema) {}
