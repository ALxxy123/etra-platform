import { createZodDto } from 'nestjs-zod';
import {
  bootcampAdminReasonSchema,
  bootcampAnnounceSchema,
  bootcampCatalogOrderSchema,
  createCourseSchema,
  updateCourseSchema,
} from '@etra/validators';

export class CreateCourseDto extends createZodDto(createCourseSchema) {}
export class UpdateCourseDto extends createZodDto(updateCourseSchema) {}
export class BootcampAdminReasonDto extends createZodDto(
  bootcampAdminReasonSchema,
) {}
export class BootcampAnnounceDto extends createZodDto(bootcampAnnounceSchema) {}
export class BootcampCatalogOrderDto extends createZodDto(
  bootcampCatalogOrderSchema,
) {}
