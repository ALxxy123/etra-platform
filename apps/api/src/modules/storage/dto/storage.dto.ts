import { createZodDto } from "nestjs-zod";
import { z } from "zod";

export const createVideoUploadSchema = z.object({
  title: z.string().min(1).max(200),
});

export const createFileUploadSchema = z.object({
  fileName: z.string().min(1).max(255),
  contentType: z.string().min(1).max(120),
});

const PRODUCT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const createProductImageUploadSchema = z.object({
  fileName: z.string().min(1).max(255),
  contentType: z.enum(PRODUCT_IMAGE_TYPES),
  fileSize: z
    .number()
    .int()
    .positive()
    .max(12 * 1024 * 1024),
});

export const finalizeProductImageUploadSchema = z.object({
  key: z
    .string()
    .regex(
      /^product-images\/\d{4}-\d{2}-\d{2}\/[\p{L}\p{N}-]+\.[a-z0-9]{1,8}$/u,
    ),
});

export class CreateVideoUploadDto extends createZodDto(
  createVideoUploadSchema,
) {}
export class CreateFileUploadDto extends createZodDto(createFileUploadSchema) {}
export class CreateProductImageUploadDto extends createZodDto(
  createProductImageUploadSchema,
) {}
export class FinalizeProductImageUploadDto extends createZodDto(
  finalizeProductImageUploadSchema,
) {}
