import { createZodDto } from 'nestjs-zod';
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
