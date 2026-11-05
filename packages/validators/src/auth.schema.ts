import { z } from 'zod';
import { ROLES } from '@etra/constants';

/** كلمة مرور قوية: 8+ أحرف، حرف كبير وصغير ورقم */
/**
 * سقف الطول: كلمة مرور بميغابايت تُجزَّأ بـargon2 عند كل محاولة، فتستهلك
 * المعالج بلا حدّ. ١٢٨ حرفاً تتّسع لأطول عبارة مرور ولأي مدير كلمات مرور.
 */
export const PASSWORD_MAX_LENGTH = 128;

const passwordSchema = z
  .string()
  .min(8, 'كلمة المرور يجب أن تكون 8 أحرف على الأقل')
  .max(PASSWORD_MAX_LENGTH, `كلمة المرور يجب ألا تتجاوز ${PASSWORD_MAX_LENGTH} حرفاً`)
  .regex(/[A-Z]/, 'يجب أن تحتوي على حرف كبير')
  .regex(/[a-z]/, 'يجب أن تحتوي على حرف صغير')
  .regex(/[0-9]/, 'يجب أن تحتوي على رقم');

export const registerSchema = z.object({
  fullName: z.string().min(3, 'الاسم الكامل مطلوب').max(120),
  email: z.string().email('بريد إلكتروني غير صالح'),
  password: passwordSchema,
  phone: z
    .string()
    .regex(/^(\+?966|0)?5\d{8}$/, 'رقم جوال سعودي غير صالح')
    .optional(),
  // كود السفير الاختياري عند التسجيل
  ambassadorCode: z.string().trim().min(3).max(32).optional(),
  role: z
    .enum([ROLES.STUDENT, ROLES.MENTOR, ROLES.AMBASSADOR])
    .default(ROLES.STUDENT),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const bootstrapAdminSchema = registerSchema
  .omit({ role: true, ambassadorCode: true })
  .extend({
    token: z.string().min(8).optional(),
  });
export type BootstrapAdminInput = z.infer<typeof bootstrapAdminSchema>;

/** رمز التحقق: ٦ أرقام فقط — نقبل المسافات لأن اللصق من البريد يجلبها. */
const otpCodeSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/\s+/g, ''))
  .pipe(z.string().regex(/^\d{6}$/, 'الرمز ٦ أرقام'));

const otpPurposeSchema = z.enum(['REGISTER', 'LOGIN']);

export const verifyOtpSchema = z.object({
  email: z.string().email('بريد إلكتروني غير صالح'),
  code: otpCodeSchema,
  purpose: otpPurposeSchema.default('REGISTER'),
});
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;

export const resendOtpSchema = z.object({
  email: z.string().email('بريد إلكتروني غير صالح'),
  purpose: otpPurposeSchema.default('REGISTER'),
});
export type ResendOtpInput = z.infer<typeof resendOtpSchema>;

export const loginSchema = z.object({
  email: z.string().email('بريد إلكتروني غير صالح'),
  password: z.string().min(1, 'كلمة المرور مطلوبة').max(1024, 'بيانات الدخول غير صحيحة'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const requestResetSchema = z.object({
  email: z.string().email('بريد إلكتروني غير صالح'),
  // Only a programme slug, never an arbitrary URL, may be carried in email.
  next: z.string().max(240).regex(/^\/bootcamps\/[a-zA-Z0-9\u0600-\u06ff_-]+$/).optional(),
});
export type RequestResetInput = z.infer<typeof requestResetSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(10),
  password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
