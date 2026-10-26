import { createZodDto } from 'nestjs-zod';
import { recordGuidanceFinalAssessmentSchema, revokeGuidanceCertificateSchema } from '@etra/validators';

export class RecordGuidanceFinalAssessmentDto extends createZodDto(recordGuidanceFinalAssessmentSchema) {}
export class RevokeGuidanceCertificateDto extends createZodDto(revokeGuidanceCertificateSchema) {}
