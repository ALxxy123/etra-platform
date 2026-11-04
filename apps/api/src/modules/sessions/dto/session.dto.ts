import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** يقبل نصّ ISO أو Date ويعيد Date — أجسام JSON لا تحمل تواريخ أصلاً. */
const dateInput = z.coerce.date();

/** نافذة زمنية صالحة: النهاية بعد البداية، والمدة ضمن حدود معقولة. */
function refineWindow(
  value: { startAt: Date; endAt: Date },
  ctx: z.RefinementCtx,
) {
  const minutes = (value.endAt.getTime() - value.startAt.getTime()) / 60_000;
  if (minutes <= 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['endAt'],
      message: 'وقت النهاية يجب أن يكون بعد وقت البداية',
    });
    return;
  }
  if (minutes > 8 * 60) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['endAt'],
      message: 'مدة الجلسة لا تتجاوز ٨ ساعات',
    });
  }
}

export const createSessionSchema = z
  .object({
    title: z.string().min(2).max(200),
    description: z.string().max(5_000).optional(),
    courseId: z.string().uuid().optional(),
    startAt: dateInput,
    endAt: dateInput,
    meetingUrl: z.string().url().max(500).optional(),
    /// جلسة جماعية بسعة أكبر من واحد؛ السعة تُشتقّ من النوع في الخدمة
    capacity: z.number().int().min(1).max(200).default(1),
    kind: z.enum(['ONE_ON_ONE', 'GROUP']).default('GROUP'),
  })
  .superRefine(refineWindow);

/** رابط يُعرض للطالب زرّاً قابلاً للنقر — http(s) وحده. */
const httpUrl = z
  .string()
  .url()
  .max(500)
  .refine((value) => /^https?:\/\//i.test(value), {
    message: 'الرابط يجب أن يبدأ بـ http أو https',
  });

/** طريقة البث: رابط خارجي (ديسكورد/زووم) أو فصل إترا المباشر المدمج. */
export const sessionDelivery = z.enum(['EXTERNAL', 'ETRA_LIVE']);

/**
 * جدول معسكر كامل دفعةً واحدة — ما يولّده «منشئ الجدول» عند المرشد.
 * السقف ٦٠: معسكر ثلاثة أشهر بخمس جلسات أسبوعياً، وما فوقه خطأ إدخال.
 */
export const batchSessionsSchema = z.object({
  sessions: z
    .array(
      z
        .object({
          title: z.string().trim().min(2).max(200),
          description: z.string().max(5_000).optional(),
          startAt: dateInput,
          endAt: dateInput,
          meetingUrl: httpUrl.optional(),
          delivery: sessionDelivery.default('EXTERNAL'),
        })
        .superRefine(refineWindow),
    )
    .min(1, 'أضف جلسة واحدة على الأقل')
    .max(60, 'لا تتجاوز الدفعة ٦٠ جلسة'),
});

export const updateSessionSchema = z
  .object({
    title: z.string().min(2).max(200).optional(),
    description: z.string().max(5_000).optional(),
    meetingUrl: z.string().url().max(500).optional(),
    delivery: sessionDelivery.optional(),
    startAt: dateInput.optional(),
    endAt: dateInput.optional(),
    capacity: z.number().int().min(1).max(200).optional(),
  })
  .superRefine((value, ctx) => {
    // النافذة تُفحص فقط حين يُرسَل طرفاها معاً؛ إرسال طرف واحد يُرفض لأن
    // التحقق من الترتيب يحتاج القيمتين، والخدمة لا تخمّن الطرف الغائب.
    if (value.startAt && value.endAt) {
      refineWindow({ startAt: value.startAt, endAt: value.endAt }, ctx);
      return;
    }
    if (value.startAt || value.endAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['startAt'],
        message: 'أرسل وقتَي البداية والنهاية معاً عند تعديل التوقيت',
      });
    }
  });

export const bookSessionSchema = z.object({
  scheduleId: z.string().uuid(),
  goals: z.string().max(2_000).optional(),
});

export const joinSessionSchema = z.object({
  goals: z.string().max(2_000).optional(),
});

export const completeSessionSchema = z.object({
  summary: z.string().max(10_000).optional(),
  recordingUrl: z.string().url().max(500).optional(),
  /// حضور كل مشارك — المفتاح معرّف الطالب
  attendance: z.record(z.string().uuid(), z.boolean()).optional(),
});

/**
 * نشر تسجيل الجلسة — مسار مستقلّ عن التعديل.
 *
 * كان يمرّ عبر `PATCH /sessions/:id`، ومخطّط التعديل لا يعرف `recordingUrl`
 * فيحذفه بصمت، والتعديل يرفض الجلسة المنتهية أصلاً — وهي الحالة الوحيدة التي
 * يتوفّر فيها تسجيل. فلم يُنشر تسجيل واحد من الواجهة. والرابط يُعرض للطالب
 * رابطاً قابلاً للنقر، فـ http(s) وحده.
 */
export const recordingSchema = z.object({
  recordingUrl: z
    .string()
    .url()
    .max(500)
    .refine((value) => /^https?:\/\//i.test(value), {
      message: 'رابط التسجيل يجب أن يبدأ بـ http أو https',
    }),
});

export const createScheduleSchema = z
  .object({
    title: z.string().min(2).max(200),
    description: z.string().max(2_000).optional(),
    startAt: dateInput,
    endAt: dateInput,
    meetingUrl: z.string().url().max(500).optional(),
  })
  .superRefine(refineWindow);

export const actionItemSchema = z.object({
  text: z.string().min(1).max(500),
});

export const updateActionItemSchema = z.object({
  text: z.string().min(1).max(500).optional(),
  done: z.boolean().optional(),
  order: z.number().int().nonnegative().optional(),
});

export class CreateSessionDto extends createZodDto(createSessionSchema) {}
export class UpdateSessionDto extends createZodDto(updateSessionSchema) {}
export class BookSessionDto extends createZodDto(bookSessionSchema) {}
export class JoinSessionDto extends createZodDto(joinSessionSchema) {}
export class CompleteSessionDto extends createZodDto(completeSessionSchema) {}
export class RecordingDto extends createZodDto(recordingSchema) {}
export class BatchSessionsDto extends createZodDto(batchSessionsSchema) {}
export class CreateScheduleDto extends createZodDto(createScheduleSchema) {}
export class ActionItemDto extends createZodDto(actionItemSchema) {}
export class UpdateActionItemDto extends createZodDto(updateActionItemSchema) {}
