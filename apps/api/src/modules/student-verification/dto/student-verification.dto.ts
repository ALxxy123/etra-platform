import { createZodDto } from 'nestjs-zod';
import {
  createUniversitySchema,
  requestStudentOtpSchema,
  reviewStudentProofSchema,
  submitStudentProofSchema,
  updateUniversitySchema,
  verifyStudentOtpSchema,
} from '@etra/validators';

export class RequestStudentOtpDto extends createZodDto(
  requestStudentOtpSchema,
) {}
export class VerifyStudentOtpDto extends createZodDto(verifyStudentOtpSchema) {}
export class SubmitStudentProofDto extends createZodDto(
  submitStudentProofSchema,
) {}
export class ReviewStudentProofDto extends createZodDto(
  reviewStudentProofSchema,
) {}
export class CreateUniversityDto extends createZodDto(createUniversitySchema) {}
export class UpdateUniversityDto extends createZodDto(updateUniversitySchema) {}
