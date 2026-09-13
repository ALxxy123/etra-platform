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

/**
 * أغراض الصور — نسخة الحدود القصوى هنا سقفٌ عام، والحدّ الدقيق لكل غرض
 * يُطبَّق في `StorageService` (`IMAGE_PURPOSES`) حيث تُفحص الصلاحية أيضاً.
 */
export const IMAGE_PURPOSE_VALUES = [
  "product-images",
  "blog-covers",
  "badge-icons",
  "avatars",
  "student-proofs",
  "certificate-templates",
  "partner-logos",
] as const;

/**
 * الأنواع المقبولة في المسار العام — سقفٌ لا حدّ.
 *
 * الحدّ الدقيق لكل غرض في `IMAGE_PURPOSES`: الـPDF مقبول لإثبات الطالب وحده،
 * ومحاولة رفعه غلافَ منتج تُرفض في الخدمة لا هنا.
 */
const UPLOAD_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;

export const createImageUploadSchema = z.object({
  purpose: z.enum(IMAGE_PURPOSE_VALUES),
  fileName: z.string().min(1).max(255),
  contentType: z.enum(UPLOAD_CONTENT_TYPES),
  fileSize: z
    .number()
    .int()
    .positive()
    .max(12 * 1024 * 1024),
});

export const finalizeImageUploadSchema = z.object({
  purpose: z.enum(IMAGE_PURPOSE_VALUES),
  // الشكل العام؛ ومطابقة البادئة للغرض تقع في الخدمة فلا يُعتمد مفتاحُ
  // غرضٍ تحت اسم غرض آخر.
  key: z
    .string()
    .regex(/^[a-z-]+\/\d{4}-\d{2}-\d{2}\/[\p{L}\p{N}-]+\.[a-z0-9]{1,8}$/u),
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
export class CreateImageUploadDto extends createZodDto(
  createImageUploadSchema,
) {}
export class FinalizeImageUploadDto extends createZodDto(
  finalizeImageUploadSchema,
) {}
