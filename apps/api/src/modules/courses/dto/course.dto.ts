import { createZodDto } from 'nestjs-zod';
import { createCourseSchema, updateCourseSchema } from '@etra/validators';

export class CreateCourseDto extends createZodDto(createCourseSchema) {}
export class UpdateCourseDto extends createZodDto(updateCourseSchema) {}
