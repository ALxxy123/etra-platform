import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const updatePreferencesSchema = z
  .object({
    reminders: z.boolean().optional(),
    motivation: z.boolean().optional(),
    news: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'لا تغيير في الطلب');

export class UpdatePreferencesDto extends createZodDto(updatePreferencesSchema) {}

export const unsubscribeSchema = z.object({ token: z.string().min(1).max(1024) }).strict();

export class UnsubscribeDto extends createZodDto(unsubscribeSchema) {}

/** قرار إداري بلا سبب مكتوب لا يُراجَع بعد شهر — السبب إلزامي. */
const reason = z.string().trim().min(3).max(500);

export const setRuleSchema = z.object({ enabled: z.boolean(), reason }).strict();

export class SetRuleDto extends createZodDto(setRuleSchema) {}

export const retryMessageSchema = z.object({ reason }).strict();

export class RetryMessageDto extends createZodDto(retryMessageSchema) {}

export const testMessageSchema = z.object({ kind: z.string().min(1).max(64) }).strict();

export class TestMessageDto extends createZodDto(testMessageSchema) {}

export const LIFECYCLE_STATUSES = [
  'SCHEDULED',
  'PROCESSING',
  'ACCEPTED',
  'DRY_RUN',
  'CANCELLED',
  'FAILED',
  'UNCERTAIN',
] as const;

export const listMessagesSchema = z.object({
  cursor: z.string().uuid().optional(),
  status: z.enum(LIFECYCLE_STATUSES).optional(),
  kind: z.string().min(1).max(64).optional(),
});
