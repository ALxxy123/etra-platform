import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const createPayoutSchema = z.object({
  ambassadorId: z.string().uuid(),
  amount: z.number().positive(),
  reference: z.string().max(120).optional(),
});

export class CreatePayoutDto extends createZodDto(createPayoutSchema) {}

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const applyAmbassadorSchema = z.object({
  fullName: text(3, 120),
  phone: z
    .string()
    .trim()
    .regex(/^(\+?966|0)?5\d{8}$/, 'رقم جوال سعودي غير صالح')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  city: text(2, 80).optional().or(z.literal('').transform(() => undefined)),
  channels: text(5, 600),
  audienceSize: text(1, 80).optional().or(z.literal('').transform(() => undefined)),
  motivation: text(20, 1500),
});

export class ApplyAmbassadorDto extends createZodDto(applyAmbassadorSchema) {}

export const bankDetailsSchema = z.object({
  accountName: text(3, 120),
  bankName: text(2, 80),
  iban: text(10, 40),
});

export class BankDetailsDto extends createZodDto(bankDetailsSchema) {}

export const reviewApplicationSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  note: z.string().trim().max(600).optional(),
});

export class ReviewApplicationDto extends createZodDto(reviewApplicationSchema) {}

export const payoutActionSchema = z.object({
  reference: z.string().trim().max(120).optional(),
  note: z.string().trim().max(600).optional(),
});

export class PayoutActionDto extends createZodDto(payoutActionSchema) {}

export const profileActiveSchema = z.object({ isActive: z.boolean() });

export class ProfileActiveDto extends createZodDto(profileActiveSchema) {}
