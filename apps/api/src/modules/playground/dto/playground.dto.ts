import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * اللغات المدعومة في المحرر. قائمة مغلقة لا نصّ حرّ: قيمة اللغة تدخل مفتاح
 * التفرّد وتختار محرّك التشغيل في المتصفح، فقبول أي نصّ يعني مقتطفات يتيمة.
 */
export const PLAYGROUND_LANGUAGES = [
  'python',
  'javascript',
  'typescript',
  'html',
  'sql',
] as const;

export const saveSnippetSchema = z.object({
  lessonId: z.string().uuid().optional(),
  language: z.enum(PLAYGROUND_LANGUAGES).default('python'),
  source: z.string().max(100_000),
  /// مخرجات آخر تشغيل في المتصفح — تُقصّ لأنها للعرض لا للأرشفة
  lastOutput: z.string().max(20_000).optional(),
});

export class SaveSnippetDto extends createZodDto(saveSnippetSchema) {}
