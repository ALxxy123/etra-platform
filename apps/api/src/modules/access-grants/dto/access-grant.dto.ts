import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * منح مقعد مجاني.
 *
 * السبب إلزامي: منحةٌ بلا سبب مكتوب لا تُراجَع بعد شهر، ودفترٌ لا يُراجَع لا
 * قيمة له.
 */
export const grantAccessSchema = z.object({
  studentId: z.string().uuid(),
  courseId: z.string().uuid(),
  reason: z.string().trim().min(3).max(200),
  note: z.string().trim().max(512).optional(),
});

export class GrantAccessDto extends createZodDto(grantAccessSchema) {}
