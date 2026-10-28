import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const reason = z.string().trim().min(3).max(1000);
const timestamp = z.iso.datetime({ offset: true });

export const createGuidanceAccessGrantSchema = z.object({
  userId: z.uuid(),
  trackId: z.uuid(),
  packageVersionId: z.uuid(),
  requestKey: z.uuid(),
  startsAt: timestamp,
  endsAt: timestamp,
  reason,
}).strict().refine((value) => new Date(value.endsAt) > new Date(value.startsAt), {
  path: ['endsAt'], message: 'نهاية المنح يجب أن تكون بعد بدايته',
});

export const extendGuidanceAccessGrantSchema = z.object({ endsAt: timestamp, reason }).strict();
export const revokeGuidanceAccessGrantSchema = z.object({ reason }).strict();
export const updateGuidanceTrackLaunchSchema = z.object({
  launchState: z.enum(['PREPARATION', 'PRIVATE', 'OPEN', 'ENROLLMENT_PAUSED']),
  emergencyDisabled: z.boolean(),
  reason,
}).strict();

export class CreateGuidanceAccessGrantDto extends createZodDto(createGuidanceAccessGrantSchema) {}
export class ExtendGuidanceAccessGrantDto extends createZodDto(extendGuidanceAccessGrantSchema) {}
export class RevokeGuidanceAccessGrantDto extends createZodDto(revokeGuidanceAccessGrantSchema) {}
export class UpdateGuidanceTrackLaunchDto extends createZodDto(updateGuidanceTrackLaunchSchema) {}
