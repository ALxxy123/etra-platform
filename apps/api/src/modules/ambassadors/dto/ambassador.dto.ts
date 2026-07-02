import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const createPayoutSchema = z.object({
  ambassadorId: z.string().uuid(),
  amount: z.number().positive(),
  reference: z.string().max(120).optional(),
});

export class CreatePayoutDto extends createZodDto(createPayoutSchema) {}
