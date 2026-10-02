import { createZodDto } from 'nestjs-zod';
import {
  bookGuidanceIntroSchema,
  createGuidanceIntroSlotsSchema,
} from '@etra/validators';

export class BookGuidanceIntroDto extends createZodDto(bookGuidanceIntroSchema) {}
export class CreateGuidanceIntroSlotsDto extends createZodDto(createGuidanceIntroSlotsSchema) {}
