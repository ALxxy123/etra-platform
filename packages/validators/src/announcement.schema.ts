import { z } from 'zod';
import { ANNOUNCEMENT_AUDIENCE } from '@etra/constants';

const audience = z.enum([
  ANNOUNCEMENT_AUDIENCE.ALL,
  ANNOUNCEMENT_AUDIENCE.STUDENTS,
  ANNOUNCEMENT_AUDIENCE.MENTORS,
  ANNOUNCEMENT_AUDIENCE.AMBASSADORS,
]);

export const createAnnouncementSchema = z.object({
  title: z.string().trim().min(3).max(200),
  body: z.string().trim().min(3).max(5000),
  audience: audience.default(ANNOUNCEMENT_AUDIENCE.ALL),
  expiresAt: z.coerce.date().optional(),
  /** النشر الفوري: يُنشئ إشعاراً داخل المنصة لكل الجمهور المستهدف. */
  publish: z.boolean().default(false),
  /** إرسال نسخة بالبريد أيضاً — يتطلب ضبط مزوّد البريد. */
  sendEmail: z.boolean().default(false),
});
export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;

export const updateAnnouncementSchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    body: z.string().trim().min(3).max(5000),
    audience,
    expiresAt: z.coerce.date().nullable(),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'لا يوجد تغيير مطلوب',
  });
export type UpdateAnnouncementInput = z.infer<typeof updateAnnouncementSchema>;

export const publishAnnouncementSchema = z.object({
  sendEmail: z.boolean().default(false),
});
export type PublishAnnouncementInput = z.infer<
  typeof publishAnnouncementSchema
>;
