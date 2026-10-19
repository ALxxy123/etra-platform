import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  announcementAudiencePreviewSchema,
  createAnnouncementSchema,
  publishAnnouncementSchema,
  scheduleAnnouncementSchema,
  testAnnouncementSchema,
  updateAnnouncementSchema,
} from '@etra/validators';

export class CreateAnnouncementDto extends createZodDto(
  createAnnouncementSchema,
) {}
export class UpdateAnnouncementDto extends createZodDto(
  updateAnnouncementSchema,
) {}
export class PublishAnnouncementDto extends createZodDto(
  publishAnnouncementSchema,
) {}
export class TestAnnouncementDto extends createZodDto(testAnnouncementSchema) {}
export class ScheduleAnnouncementDto extends createZodDto(
  scheduleAnnouncementSchema,
) {}
export class AnnouncementAudiencePreviewDto extends createZodDto(
  announcementAudiencePreviewSchema,
) {}

export const announcementDeliveriesQuerySchema = z.object({
  status: z.enum(['FAILED', 'PENDING', 'SENDING', 'SENT', 'SKIPPED', 'ALL']).default('FAILED'),
  search: z.string().trim().max(200).default(''),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
}).strict();

export const retryAnnouncementDeliveriesSchema = z.object({
  deliveryIds: z.array(z.string().uuid()).min(1).max(500).refine(
    (ids) => new Set(ids).size === ids.length,
    'اختر كل مستلم مرة واحدة فقط',
  ).optional(),
  acknowledgePossibleDuplicates: z.literal(true),
}).strict();

export class AnnouncementDeliveriesQueryDto extends createZodDto(
  announcementDeliveriesQuerySchema,
) {}
export class RetryAnnouncementDeliveriesDto extends createZodDto(
  retryAnnouncementDeliveriesSchema,
) {}
