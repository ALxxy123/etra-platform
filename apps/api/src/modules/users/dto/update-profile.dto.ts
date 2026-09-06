import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ROLES, USER_STATUS } from '@etra/constants';

export const updateProfileSchema = z.object({
  fullName: z.string().min(3).max(120).optional(),
  phone: z
    .string()
    .regex(/^(\+?966|0)?5\d{8}$/, 'رقم جوال سعودي غير صالح')
    .optional()
    .or(z.literal('')),
  bio: z.string().max(1_000).optional(),
  avatarUrl: z.string().url().optional().or(z.literal('')),
});

export class UpdateProfileDto extends createZodDto(updateProfileSchema) {}

/**
 * الأدوار التي يمنحها الأدمن. تختلف عن قائمة **التسجيل الذاتي** في
 * `auth.schema.ts`: لا أحد يسجّل نفسه محاسباً، فـ`FINANCE` هنا وليس هناك.
 */
export const updateUserRoleSchema = z.object({
  role: z.enum([
    ROLES.ADMIN,
    ROLES.MENTOR,
    ROLES.STUDENT,
    ROLES.AMBASSADOR,
    ROLES.FINANCE,
  ]),
});

export const updateUserStatusSchema = z.object({
  status: z.enum([
    USER_STATUS.PENDING,
    USER_STATUS.ACTIVE,
    USER_STATUS.INACTIVE,
    USER_STATUS.SUSPENDED,
  ]),
});

/**
 * إعفاء حساب بعينه من رمز الدخول. `exempt` صريح لا «قلب الحالة»: زرّان في
 * لوحتين مفتوحتين على نفس الصفّ كانا سيتناوبان المنح والسحب بلا أن يقصد أحد.
 */
export const updateLoginOtpExemptSchema = z.object({
  exempt: z.boolean(),
});

export const assignMentorSchema = z.object({
  mentorId: z.string().uuid(),
  courseId: z.string().uuid().optional(),
});

export class UpdateUserRoleDto extends createZodDto(updateUserRoleSchema) {}
export class UpdateUserStatusDto extends createZodDto(updateUserStatusSchema) {}
export class AssignMentorDto extends createZodDto(assignMentorSchema) {}
export class UpdateLoginOtpExemptDto extends createZodDto(
  updateLoginOtpExemptSchema,
) {}
