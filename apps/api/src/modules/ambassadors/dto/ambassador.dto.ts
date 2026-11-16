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

export class AmbassadorPerformanceQueryDto extends createZodDto(z.object({
  days: z.enum(['7', '30', '90']).default('30'),
  search: z.string().trim().max(100).default(''),
  membership: z.enum(['all', 'active', 'suspended']).default('all'),
  activity: z.enum(['all', 'engaged', 'quiet', 'needs-reply']).default('all'),
  sort: z.enum(['sales', 'revenue', 'messages', 'recent']).default('sales'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
})) {}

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

export const profileActiveSchema = z.object({
  isActive: z.boolean(),
  /** سبب الإيقاف أو إعادة التفعيل — يُحفظ في سجل التدقيق. */
  reason: z.string().trim().max(300).optional(),
});

export class ProfileActiveDto extends createZodDto(profileActiveSchema) {}

// ───────────────────────── محادثات السفراء ─────────────────────────

/**
 * جسم الإرسال. `clientMessageId` مفتاح تكرار يولّده العميل لكل رسالة: إعادة
 * المحاولة بعد انقطاع تعيد الرسالة المحفوظة ولا تُنشئ ثانية. لا يوجد هنا أي
 * معرّف مرسل — الهوية من الجلسة وحدها.
 */
export const chatSendSchema = z.object({
  // الحدّ الفعلي (٢٠٠٠ حرف) يُفرض بعد التطبيع في الخدمة برسالة واضحة.
  body: z.string().min(1).max(8000),
  clientMessageId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, 'مفتاح الرسالة غير صالح'),
  replyToId: z.string().uuid().optional(),
});

export class ChatSendDto extends createZodDto(chatSendSchema) {}

export const adminChatSendSchema = chatSendSchema.extend({
  /** إرسال باسم «إترا | ETRA» بدل الحساب الشخصي للمسؤول. */
  asOfficial: z.boolean().optional(),
});

export class AdminChatSendDto extends createZodDto(adminChatSendSchema) {}

export const chatReadSchema = z.object({
  seq: z.number().int().min(0).max(2_000_000_000),
});

export class ChatReadDto extends createZodDto(chatReadSchema) {}

export const chatReportSchema = z.object({ reason: text(3, 500) });

export class ChatReportDto extends createZodDto(chatReportSchema) {}

export const chatHideSchema = z.object({ reason: text(3, 300) });

export class ChatHideDto extends createZodDto(chatHideSchema) {}

export const chatMuteSchema = z.object({
  userId: z.string().uuid(),
  minutes: z.number().int().min(15).max(43_200),
  reason: text(3, 300),
});

export class ChatMuteDto extends createZodDto(chatMuteSchema) {}

export const chatReportActionSchema = z.object({
  status: z.enum(['ACTIONED', 'DISMISSED']),
});

export class ChatReportActionDto extends createZodDto(chatReportActionSchema) {}

export const chatResolveSchema = z.object({ resolved: z.boolean() });

export class ChatResolveDto extends createZodDto(chatResolveSchema) {}

// ───────────────────────── خصم السفير الشخصي ─────────────────────────

/** السبب إلزامي: كل تعديل على نسبة أو أهلية يُحفظ في سجل التدقيق بسببه. */
export const updatePersonalDiscountSchema = z
  .object({
    isActive: z.boolean().optional(),
    percent: z.number().min(1).max(100).optional(),
    maxUses: z.number().int().min(0).max(10_000).optional(),
    expiresAt: z.coerce.date().nullable().optional(),
    scope: z.enum(['ALL', 'COURSES', 'SPECIFIC_COURSES']).optional(),
    courseIds: z.array(z.string().uuid()).max(50).optional(),
    reason: text(3, 300),
  })
  .refine((v) => Object.keys(v).some((key) => key !== 'reason'), 'لا تعديل في الكود');

export class UpdatePersonalDiscountDto extends createZodDto(updatePersonalDiscountSchema) {}

export const personalDiscountPolicySchema = z
  .object({
    enabled: z.boolean().optional(),
    percent: z.number().min(1).max(100).optional(),
    maxUses: z.number().int().min(0).max(10_000).optional(),
    combineWithStudentDiscount: z.boolean().optional(),
    applyToExisting: z.boolean().optional(),
    reason: text(3, 300),
  })
  .refine((v) => Object.keys(v).some((key) => key !== 'reason'), 'لا تعديل في السياسة');

export class PersonalDiscountPolicyDto extends createZodDto(personalDiscountPolicySchema) {}
