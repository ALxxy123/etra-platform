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
 * نشر ملفّ المرشد في صفحة «مرشدو إترا» — منفصل عن `updateProfileSchema`
 * لأن الأول يخدم `PATCH /users/me` كذلك، ولا يُنشر مرشدٌ نفسه.
 */
export const updateMentorVisibilitySchema = z.object({
  published: z.boolean(),
});

export class UpdateMentorVisibilityDto extends createZodDto(
  updateMentorVisibilitySchema,
) {}

export const updateUserRoleSchema = z.object({
  role: z.enum([ROLES.ADMIN, ROLES.MENTOR, ROLES.STUDENT, ROLES.AMBASSADOR]),
});

export const updateUserStatusSchema = z.object({
  status: z.enum([
    USER_STATUS.PENDING,
    USER_STATUS.ACTIVE,
    USER_STATUS.INACTIVE,
    USER_STATUS.SUSPENDED,
  ]),
});

export const assignMentorSchema = z.object({
  mentorId: z.string().uuid(),
  courseId: z.string().uuid().optional(),
});

export class UpdateUserRoleDto extends createZodDto(updateUserRoleSchema) {}
export class UpdateUserStatusDto extends createZodDto(updateUserStatusSchema) {}
export class AssignMentorDto extends createZodDto(assignMentorSchema) {}
