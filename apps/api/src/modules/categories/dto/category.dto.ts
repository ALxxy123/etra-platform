import { createZodDto } from 'nestjs-zod';
import {
  createCourseCategorySchema,
  updateCourseCategorySchema,
} from '@etra/validators';

export class CreateCourseCategoryDto extends createZodDto(
  createCourseCategorySchema,
) {}
export class UpdateCourseCategoryDto extends createZodDto(
  updateCourseCategorySchema,
) {}
