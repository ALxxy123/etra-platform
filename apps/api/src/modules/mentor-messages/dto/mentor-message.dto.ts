import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const MENTOR_MESSAGE_LIMITS = {
  subjectMin: 3,
  subjectMax: 150,
  bodyMin: 10,
  bodyMax: 5000,
} as const;

export const mentorMessageContentSchema = z
  .object({
    subject: z
      .string()
      .trim()
      .min(MENTOR_MESSAGE_LIMITS.subjectMin, 'العنوان قصير جداً')
      .max(MENTOR_MESSAGE_LIMITS.subjectMax, 'العنوان طويل جداً')
      // سطر جديد في العنوان يُفسد ترويسة البريد عند بعض المزوّدين.
      .refine((value) => !/[\r\n]/.test(value), 'العنوان سطر واحد'),
    body: z
      .string()
      .trim()
      .min(MENTOR_MESSAGE_LIMITS.bodyMin, 'نص الرسالة قصير جداً')
      .max(MENTOR_MESSAGE_LIMITS.bodyMax, 'نص الرسالة طويل جداً'),
  })
  .strict();

export type MentorMessageContent = z.infer<typeof mentorMessageContentSchema>;

export class MentorMessageContentDto extends createZodDto(
  mentorMessageContentSchema,
) {}
