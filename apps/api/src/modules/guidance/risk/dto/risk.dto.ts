import { createZodDto } from 'nestjs-zod';
import { followUpGuidanceRiskSchema, resolveGuidanceRiskSchema } from '@etra/validators';

export class ResolveGuidanceRiskDto extends createZodDto(resolveGuidanceRiskSchema) {}
export class FollowUpGuidanceRiskDto extends createZodDto(followUpGuidanceRiskSchema) {}
