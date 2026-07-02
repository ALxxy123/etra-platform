import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const createQuizSchema = z.object({
  courseId: z.string().uuid(),
  lessonId: z.string().uuid().optional(),
  title: z.string().min(2).max(200),
  description: z.string().max(5_000).optional(),
  passingScore: z.number().int().min(0).max(100).default(60),
  timeLimitMin: z.number().int().positive().optional(),
  maxAttempts: z.number().int().nonnegative().default(0),
});

export const updateQuizSchema = createQuizSchema
  .omit({ courseId: true })
  .partial();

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

export class CreateQuizDto extends createZodDto(createQuizSchema) {}
export class UpdateQuizDto extends createZodDto(updateQuizSchema) {}
export class SubmitAttemptDto extends createZodDto(submitAttemptSchema) {}
