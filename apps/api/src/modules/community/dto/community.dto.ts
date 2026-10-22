import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { partialPatch } from '@etra/validators';

export const createCategorySchema = z.object({
  name: z.string().min(2).max(100),
  slug: z
    .string()
    .min(2)
    .max(100)
    .regex(/^[a-z0-9-]+$/, 'slug يجب أن يكون أحرف صغيرة وأرقام وشرطات فقط'),
  description: z.string().max(1_000).optional(),
  order: z.number().int().nonnegative().default(0),
  isActive: z.boolean().default(true),
});

export const updateCategorySchema = partialPatch(createCategorySchema);

export const createThreadSchema = z.object({
  categoryId: z.string().uuid(),
  title: z.string().min(5).max(200),
  body: z.string().min(10).max(20_000),
});

export const updateThreadSchema = z.object({
  title: z.string().min(5).max(200).optional(),
  body: z.string().min(10).max(20_000).optional(),
});

/** إجراءات الإشراف — منفصلة عن تعديل الكاتب لمحتواه. */
export const moderateThreadSchema = z.object({
  status: z.enum(['OPEN', 'LOCKED', 'HIDDEN']).optional(),
  isPinned: z.boolean().optional(),
  categoryId: z.string().uuid().optional(),
});

export const createReplySchema = z.object({
  body: z.string().min(2).max(10_000),
  /// ردّ على ردّ — مستوى تداخل واحد
  parentId: z.string().uuid().optional(),
});

export const updateReplySchema = z.object({
  body: z.string().min(2).max(10_000),
});

export class CreateCategoryDto extends createZodDto(createCategorySchema) {}
export class UpdateCategoryDto extends createZodDto(updateCategorySchema) {}
export class CreateThreadDto extends createZodDto(createThreadSchema) {}
export class UpdateThreadDto extends createZodDto(updateThreadSchema) {}
export class ModerateThreadDto extends createZodDto(moderateThreadSchema) {}
export class CreateReplyDto extends createZodDto(createReplySchema) {}
export class UpdateReplyDto extends createZodDto(updateReplySchema) {}
