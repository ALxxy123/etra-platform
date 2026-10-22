import { z } from 'zod';
import { partialPatch } from './patch.js';

/** مخططات التوثيق الطلابي الجامعي — مشتركة بين الواجهة والخادم. */

export const requestStudentOtpSchema = z.object({
  universityEmail: z.string().trim().toLowerCase().email().max(200),
});

export const verifyStudentOtpSchema = z.object({
  // ستّ خانات بالضبط كسائر رموز المنصة
  code: z.string().trim().regex(/^\d{6}$/, 'الرمز ستّة أرقام'),
});

/**
 * حقول نموذج الإثبات. الوثيقة نفسها ملفٌّ في الطلب ذاته (`multipart`، حقل
 * `proof`) — لا رابط: الرابط كان يعني ملفاً في الحاوية العامة.
 */
export const submitStudentProofSchema = z.object({
  universityName: z.string().trim().min(2).max(200).optional(),
  universityEmail: z.string().trim().toLowerCase().email().max(200).optional(),
});

export const reviewStudentProofSchema = z.object({
  approve: z.boolean(),
  note: z.string().trim().max(500).optional(),
});

export const universitySlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9-]+$/, 'المعرّف يقبل الأحرف اللاتينية الصغيرة والأرقام و - فقط');

const baseUniversitySchema = z.object({
  name: z.string().trim().min(2).max(200),
  slug: universitySlugSchema,
  /**
   * النطاقات المقبولة بلا @. `min(1)` لأن جامعة بلا نطاق لا تطابق بريداً
   * أبداً — تُحفظ بنجاح ثم لا يستطيع أحد التوثيق بها بلا سبب ظاهر.
   */
  acceptedDomains: z
    .array(z.string().trim().min(3).max(200))
    .min(1, 'أضف نطاقاً واحداً على الأقل')
    .max(20),
  active: z.boolean().default(true),
});

export const createUniversitySchema = baseUniversitySchema;
export const updateUniversitySchema = partialPatch(baseUniversitySchema);

export type RequestStudentOtpInput = z.infer<typeof requestStudentOtpSchema>;
export type VerifyStudentOtpInput = z.infer<typeof verifyStudentOtpSchema>;
export type SubmitStudentProofInput = z.infer<typeof submitStudentProofSchema>;
export type ReviewStudentProofInput = z.infer<typeof reviewStudentProofSchema>;
export type CreateUniversityInput = z.infer<typeof createUniversitySchema>;
export type UpdateUniversityInput = z.infer<typeof updateUniversitySchema>;
