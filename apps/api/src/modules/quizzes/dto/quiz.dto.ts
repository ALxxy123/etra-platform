import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { partialPatch } from '@etra/validators';

export const createQuizSchema = z.object({
  courseId: z.string().uuid(),
  lessonId: z.string().uuid().optional(),
  title: z.string().min(2).max(200),
  description: z.string().max(5_000).optional(),
  passingScore: z.number().int().min(0).max(100).default(60),
  timeLimitMin: z.number().int().positive().optional(),
  maxAttempts: z.number().int().nonnegative().default(0),
});

export const updateQuizSchema = partialPatch(createQuizSchema.omit({ courseId: true }));

export const submitAttemptSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().uuid(),
        selectedOptionId: z.string().uuid().optional(),
        textAnswer: z.string().max(5_000).optional(),
      }),
    )
    .min(1),
});

/**
 * أنواع الأسئلة المسموح بإنشاؤها حالياً.
 *
 * `submitAttempt` يصحّح آلياً بمقارنة الخيار المختار بالخيار الصحيح الوحيد، وهو
 * ما ينطبق على MCQ وTRUE_FALSE فقط. الأنواع الأخرى في `QuestionType`
 * (MULTI_SELECT / SHORT_ANSWER / ESSAY) تحتاج تصحيحاً يدوياً لا توجد له واجهة
 * بعد — لو سُمح بإنشائها لحصل الطالب على صفر في سؤال أجابه إجابة صحيحة. نمنعها
 * عند الإدخال بدل أن نكسر النتيجة بصمت.
 */
export const AUTO_GRADED_QUESTION_TYPES = ['MCQ', 'TRUE_FALSE'] as const;

const optionSchema = z.object({
  text: z.string().min(1).max(1_000),
  isCorrect: z.boolean().default(false),
  order: z.number().int().nonnegative().default(0),
});

const questionShape = {
  type: z.enum(AUTO_GRADED_QUESTION_TYPES).default('MCQ'),
  text: z.string().min(2).max(5_000),
  points: z.number().int().positive().max(1_000).default(1),
  order: z.number().int().nonnegative().default(0),
  options: z.array(optionSchema).min(2).max(10),
};

/** خيار صحيح واحد بالضبط، وخياران فقط لسؤال صح/خطأ. */
function refineOptions(
  value: { type: string; options: { isCorrect: boolean }[] },
  ctx: z.RefinementCtx,
) {
  const correct = value.options.filter((o) => o.isCorrect).length;
  if (correct !== 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: 'يجب تحديد إجابة صحيحة واحدة بالضبط',
    });
  }
  if (value.type === 'TRUE_FALSE' && value.options.length !== 2) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: 'سؤال صح/خطأ يجب أن يحتوي على خيارين فقط',
    });
  }
}

export const createQuestionSchema = z
  .object(questionShape)
  .superRefine(refineOptions);

export const updateQuestionSchema = partialPatch(
  z.object(questionShape),
).superRefine((value, ctx) => {
  // التعديل جزئي: نتحقق من الخيارات فقط حين تُرسَل، ونستعمل نوع السؤال
  // المُرسَل إن وُجد وإلا نتجاوز فحص صح/خطأ (الخدمة تعيده على النوع المخزَّن).
  if (!value.options) return;
  refineOptions({ type: value.type ?? '', options: value.options }, ctx);
});

export class CreateQuizDto extends createZodDto(createQuizSchema) {}
export class UpdateQuizDto extends createZodDto(updateQuizSchema) {}
export class SubmitAttemptDto extends createZodDto(submitAttemptSchema) {}
export class CreateQuestionDto extends createZodDto(createQuestionSchema) {}
export class UpdateQuestionDto extends createZodDto(updateQuestionSchema) {}
