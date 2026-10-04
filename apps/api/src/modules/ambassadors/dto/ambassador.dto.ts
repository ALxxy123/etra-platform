import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  ambassadorApplicationSchema,
  publicAmbassadorApplicationSchema,
} from '@etra/validators';

export const createPayoutSchema = z.object({
  ambassadorId: z.string().uuid(),
  amount: z.number().positive(),
  reference: z.string().max(120).optional(),
});

export class CreatePayoutDto extends createZodDto(createPayoutSchema) {}

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

/** نموذج الطلب من لوحة الحساب — البريد من الحساب نفسه. */
export class ApplyAmbassadorDto extends createZodDto(ambassadorApplicationSchema) {}

/** النموذج العام بلا حساب — البريد من النموذج. */
export class PublicApplyAmbassadorDto extends createZodDto(publicAmbassadorApplicationSchema) {}

export const triageApplicationSchema = z
  .object({
    shortlisted: z.boolean().optional(),
    rating: z.number().int().min(0).max(5).optional(),
    internalNote: z.string().trim().max(1000).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'لا تعديل في الطلب');

export class TriageApplicationDto extends createZodDto(triageApplicationSchema) {}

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
