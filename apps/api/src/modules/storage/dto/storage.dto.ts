import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const createVideoUploadSchema = z.object({
  title: z.string().min(1).max(200),
});

export const createFileUploadSchema = z.object({
  fileName: z.string().min(1).max(255),
  contentType: z.string().min(1).max(120),
});

const PRODUCT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const createProductImageUploadSchema = z.object({
  fileName: z.string().min(1).max(255),
  contentType: z.enum(PRODUCT_IMAGE_TYPES),
  fileSize: z
    .number()
    .int()
    .positive()
    .max(12 * 1024 * 1024),
});

export class CreateVideoUploadDto extends createZodDto(
  createVideoUploadSchema,
) {}
export class CreateFileUploadDto extends createZodDto(createFileUploadSchema) {}
export class CreateProductImageUploadDto extends createZodDto(
  createProductImageUploadSchema,
) {}
