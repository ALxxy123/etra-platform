import { createZodDto } from 'nestjs-zod';
import {
  awardBadgeSchema,
  createBadgeRuleSchema,
  createBadgeSchema,
  updateBadgeRuleSchema,
  updateBadgeSchema,
} from '@etra/validators';

export class CreateBadgeDto extends createZodDto(createBadgeSchema) {}
export class UpdateBadgeDto extends createZodDto(updateBadgeSchema) {}
export class CreateBadgeRuleDto extends createZodDto(createBadgeRuleSchema) {}
export class UpdateBadgeRuleDto extends createZodDto(updateBadgeRuleSchema) {}
export class AwardBadgeDto extends createZodDto(awardBadgeSchema) {}
