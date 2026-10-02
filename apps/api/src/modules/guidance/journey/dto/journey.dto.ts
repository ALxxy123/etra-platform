import { createZodDto } from 'nestjs-zod';
import {
  createGuidancePlanSchema,
  guidancePlanRevisionSchema,
  requestGuidancePlanChangesSchema,
  reviewGuidanceBaselineSchema,
  submitGuidanceBaselineSchema,
  updateGuidancePlanSchema,
} from '@etra/validators';

export class SubmitGuidanceBaselineDto extends createZodDto(submitGuidanceBaselineSchema) {}
export class ReviewGuidanceBaselineDto extends createZodDto(reviewGuidanceBaselineSchema) {}
export class CreateGuidancePlanDto extends createZodDto(createGuidancePlanSchema) {}
export class UpdateGuidancePlanDto extends createZodDto(updateGuidancePlanSchema) {}
export class GuidancePlanRevisionDto extends createZodDto(guidancePlanRevisionSchema) {}
export class RequestGuidancePlanChangesDto extends createZodDto(requestGuidancePlanChangesSchema) {}
