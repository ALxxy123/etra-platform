import { z } from 'zod';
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

export const verifiedStudentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).default(''),
  status: z.enum(['all', 'active', 'expired']).default('all'),
  method: z.enum(['all', 'UNIVERSITY_EMAIL', 'MANUAL_PROOF']).default('all'),
});
export class VerifiedStudentsQueryDto extends createZodDto(
  verifiedStudentsQuerySchema,
) {}
