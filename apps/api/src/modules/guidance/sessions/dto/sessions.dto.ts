import { createZodDto } from 'nestjs-zod';
import {
  bookGuidanceSessionSchema,
  createGuidanceMentorSlotsSchema,
  rescheduleGuidanceSessionSchema,
} from '@etra/validators';

export class CreateGuidanceMentorSlotsDto extends createZodDto(createGuidanceMentorSlotsSchema) {}
export class BookGuidanceSessionDto extends createZodDto(bookGuidanceSessionSchema) {}
export class RescheduleGuidanceSessionDto extends createZodDto(rescheduleGuidanceSessionSchema) {}
