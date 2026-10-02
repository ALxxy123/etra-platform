import { createZodDto } from 'nestjs-zod';
import {
  createGuidancePackageSchema,
  guidanceCheckoutSchema,
  guidancePackageVersionContentSchema,
  joinGuidanceWaitlistSchema,
  setGuidanceTrackCapacitySchema,
  updateGuidancePackageSchema,
} from '@etra/validators';

export class CreateGuidancePackageDto extends createZodDto(createGuidancePackageSchema) {}
export class UpdateGuidancePackageDto extends createZodDto(updateGuidancePackageSchema) {}
export class GuidancePackageVersionContentDto extends createZodDto(guidancePackageVersionContentSchema) {}
export class SetGuidanceTrackCapacityDto extends createZodDto(setGuidanceTrackCapacitySchema) {}
export class GuidanceCheckoutDto extends createZodDto(guidanceCheckoutSchema) {}
export class JoinGuidanceWaitlistDto extends createZodDto(joinGuidanceWaitlistSchema) {}
