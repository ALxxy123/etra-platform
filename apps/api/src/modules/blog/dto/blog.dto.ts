import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { BLOG_SLUG_PATTERN, blogPostInputSchema } from '@etra/validators';

/** ما يكتبه المرشد — المسودّة متساهلة، والاكتمال يُفحص عند الإرسال. */
export class AuthorPostDto extends createZodDto(blogPostInputSchema) {}

/**
 * ما يكتبه الأدمن: الحقول نفسها، ورابط يختاره إن شاء، وحالة ينشر بها مباشرة.
 * `content` للمقالات القديمة بنصّ واحد ولمن يرسل نصّاً بلا كتل.
 */
export const adminPostSchema = blogPostInputSchema.extend({
  slug: z.string().trim().min(3).max(120).regex(BLOG_SLUG_PATTERN, 'الرابط: أحرف إنجليزية صغيرة وأرقام وشرطات').optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
  content: z.string().max(100_000).optional(),
});
export type AdminPostDto = z.infer<typeof adminPostSchema>;
export class CreatePostDto extends createZodDto(adminPostSchema) {}

/** التعديل الجزئي: لا قيم افتراضية تمحو ما لم يُرسل. */
export const updatePostSchema = z.object({
  title: z.string().trim().min(3).max(160).optional(),
  excerpt: z.string().trim().max(300).optional(),
  coverImageUrl: blogPostInputSchema.shape.coverImageUrl.removeDefault().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  blocks: blogPostInputSchema.shape.blocks.removeDefault().optional(),
  slug: adminPostSchema.shape.slug,
  status: adminPostSchema.shape.status,
  content: adminPostSchema.shape.content,
});
export class UpdatePostDto extends createZodDto(updatePostSchema) {}

export const reviewPostSchema = z.object({
  decision: z.enum(['APPROVE', 'REQUEST_CHANGES']),
  note: z.string().trim().max(1000).optional(),
});
export type ReviewPostDto = z.infer<typeof reviewPostSchema>;
export class ReviewPostBodyDto extends createZodDto(reviewPostSchema) {}

export const featureSchema = z.object({ featured: z.boolean() });
export class FeaturePostDto extends createZodDto(featureSchema) {}

export const categorySchema = z.object({
  name: z.string().trim().min(2, 'اسم التصنيف قصير').max(60),
  description: z.string().trim().max(200).optional(),
});
export type CategoryDto = z.infer<typeof categorySchema>;
export class CategoryBodyDto extends createZodDto(categorySchema) {}

export const createCommentSchema = z.object({
  postId: z.string().uuid(),
  content: z.string().min(1).max(2000),
  parentId: z.string().uuid().optional(),
});
export class CreateCommentDto extends createZodDto(createCommentSchema) {}
