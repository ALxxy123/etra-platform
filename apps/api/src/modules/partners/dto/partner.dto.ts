import { createZodDto } from 'nestjs-zod';
import { createPartnerSchema, updatePartnerSchema } from '@etra/validators';

export class CreatePartnerDto extends createZodDto(createPartnerSchema) {}
export class UpdatePartnerDto extends createZodDto(updatePartnerSchema) {}
