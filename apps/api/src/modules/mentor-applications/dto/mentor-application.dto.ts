import { createZodDto } from 'nestjs-zod';
import {
  createMentorApplicationSchema,
  reviewMentorApplicationSchema,
} from '@etra/validators';

export class CreateMentorApplicationDto extends createZodDto(
  createMentorApplicationSchema,
) {}
export class ReviewMentorApplicationDto extends createZodDto(
  reviewMentorApplicationSchema,
) {}
