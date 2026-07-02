import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const createVideoUploadSchema = z.object({
  title: z.string().min(1).max(200),
});

export const createFileUploadSchema = z.object({
  fileName: z.string().min(1).max(255),
  contentType: z.string().min(1).max(120),
});

export class CreateVideoUploadDto extends createZodDto(
  createVideoUploadSchema,
) {}
export class CreateFileUploadDto extends createZodDto(createFileUploadSchema) {}
