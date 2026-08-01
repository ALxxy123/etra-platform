import { createZodDto } from 'nestjs-zod';
import { updateSettingsSchema } from '../settings.catalog';

export class UpdateSettingsDto extends createZodDto(updateSettingsSchema) {}
