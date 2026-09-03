import { z } from 'zod';
import { SUGGESTION_STATUS } from '@etra/constants';

/**
 * نص الاقتراح.
 *
 * الحدّ الأدنى ١٠ لا ٢: المسار عام بلا مصادقة، و«١٢٣» ليست اقتراحاً بل ضجيجاً
 * يصل الأدمن كإشعار. والحدّ الأعلى يمنع إغراق القاعدة برسالة واحدة ضخمة.
 */
const suggestionMessage = z.string().trim().min(10).max(2000);

export const createSuggestionSchema = z.object({
  message: suggestionMessage,
  /**
   * البريد اختياري — يُقبل الاقتراح المجهول. لكن سلسلة فارغة تصل من حقل نموذج
   * لم يُملأ، وهي ليست بريداً ولا غياباً، فتُحوَّل إلى `undefined` قبل التحقّق
   * حتى لا يفشل الإرسال بسبب حقل تركه صاحبه فارغاً عمداً.
   */
  email: z
    .string()
    .trim()
    .max(200)
    .email('بريد غير صالح')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  name: z
    .string()
    .trim()
    .max(120)
    .optional()
    .or(z.literal('').transform(() => undefined)),
});
export type CreateSuggestionInput = z.infer<typeof createSuggestionSchema>;

export const updateSuggestionSchema = z
  .object({
    status: z.enum([
      SUGGESTION_STATUS.NEW,
      SUGGESTION_STATUS.REVIEWING,
      SUGGESTION_STATUS.ACCEPTED,
      SUGGESTION_STATUS.DECLINED,
    ]),
    adminNote: z.string().trim().max(2000).nullable(),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'لا يوجد تغيير مطلوب',
  });
export type UpdateSuggestionInput = z.infer<typeof updateSuggestionSchema>;

export const listSuggestionsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  status: z
    .enum([
      SUGGESTION_STATUS.NEW,
      SUGGESTION_STATUS.REVIEWING,
      SUGGESTION_STATUS.ACCEPTED,
      SUGGESTION_STATUS.DECLINED,
    ])
    .optional(),
});
export type ListSuggestionsQuery = z.infer<typeof listSuggestionsQuerySchema>;
