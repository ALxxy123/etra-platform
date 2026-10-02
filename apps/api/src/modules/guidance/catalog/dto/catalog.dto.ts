import { createZodDto } from 'nestjs-zod';
import {
  createGuidanceSkillSchema,
  createGuidanceTrackSchema,
  guidanceReasonSchema,
  guidanceVersionContentSchema,
  guidanceVersionTransitionSchema,
  updateGuidanceSkillSchema,
  updateGuidanceTrackSchema,
} from '@etra/validators';

export class CreateGuidanceTrackDto extends createZodDto(createGuidanceTrackSchema) {}
export class UpdateGuidanceTrackDto extends createZodDto(updateGuidanceTrackSchema) {}
export class CreateGuidanceSkillDto extends createZodDto(createGuidanceSkillSchema) {}
export class UpdateGuidanceSkillDto extends createZodDto(updateGuidanceSkillSchema) {}
export class GuidanceReasonDto extends createZodDto(guidanceReasonSchema) {}
export class GuidanceVersionContentDto extends createZodDto(guidanceVersionContentSchema) {}
export class GuidanceVersionTransitionDto extends createZodDto(guidanceVersionTransitionSchema) {}
