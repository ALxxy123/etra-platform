import { createZodDto } from 'nestjs-zod';
import {
  assignGuidanceMentorSchema,
  createGuidanceMentorSchema,
  updateGuidanceMentorSchema,
} from '@etra/validators';

export class CreateGuidanceMentorDto extends createZodDto(createGuidanceMentorSchema) {}
export class UpdateGuidanceMentorDto extends createZodDto(updateGuidanceMentorSchema) {}
export class AssignGuidanceMentorDto extends createZodDto(assignGuidanceMentorSchema) {}
