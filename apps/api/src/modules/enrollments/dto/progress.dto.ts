import { createZodDto } from 'nestjs-zod';
import { enrollSchema, updateProgressSchema } from '@etra/validators';

export class EnrollDto extends createZodDto(enrollSchema) {}
export class UpdateProgressDto extends createZodDto(updateProgressSchema) {}
