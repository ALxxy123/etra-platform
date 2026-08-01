import { createZodDto } from 'nestjs-zod';
import {
  createAnnouncementSchema,
  publishAnnouncementSchema,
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
