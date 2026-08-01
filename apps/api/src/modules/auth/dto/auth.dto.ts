import { createZodDto } from 'nestjs-zod';
import {
  bootstrapAdminSchema,
  loginSchema,
  registerSchema,
  requestResetSchema,
  resendOtpSchema,
  resetPasswordSchema,
  verifyOtpSchema,
} from '@etra/validators';

export class BootstrapAdminDto extends createZodDto(bootstrapAdminSchema) {}
export class RegisterDto extends createZodDto(registerSchema) {}
export class LoginDto extends createZodDto(loginSchema) {}
export class RequestResetDto extends createZodDto(requestResetSchema) {}
export class ResetPasswordDto extends createZodDto(resetPasswordSchema) {}
export class VerifyOtpDto extends createZodDto(verifyOtpSchema) {}
export class ResendOtpDto extends createZodDto(resendOtpSchema) {}
