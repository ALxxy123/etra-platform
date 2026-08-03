import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const startConversationSchema = z.object({
  /// الطرف الآخر — مرشد أو طالب أو موظف دعم
  userId: z.string().uuid(),
  subject: z.string().max(200).optional(),
  /// رسالة أولى اختيارية تُرسَل فور إنشاء المحادثة
  message: z.string().min(1).max(5_000).optional(),
});

export const sendMessageSchema = z.object({
  body: z.string().min(1).max(5_000),
});

export class StartConversationDto extends createZodDto(startConversationSchema) {}
export class SendMessageDto extends createZodDto(sendMessageSchema) {}
