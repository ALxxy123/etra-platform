import { z } from 'zod';

export const CERTIFICATE_TEMPLATE_FIELD_KEYS = [
  'studentName',
  'courseTitle',
  'certificateNumber',
  'issuedAt',
  'verificationCode',
  'verifyUrl',
  'mentorName',
  // «بالشراكة مع …» من لقطة الشهادة — فارغ لمعسكر بلا شريك فلا يُرسم.
  'partnerLine',
] as const;

export const certificateTemplateFieldSchema = z.object({
  key: z.enum(CERTIFICATE_TEMPLATE_FIELD_KEYS),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  width: z.number().positive().max(100),
  fontSize: z.number().positive().max(25),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, 'اللون يجب أن يكون بصيغة #RRGGBB'),
  align: z.enum(['left', 'center', 'right']),
});

export const upsertCertificateTemplateSchema = z
  .object({
    backgroundUrl: z.string().url(),
    backgroundKey: z
      .string()
      .regex(
        /^certificate-templates\/.+\.(?:png|jpe?g)$/i,
        'قالب الشهادة يجب أن يكون PNG أو JPEG',
      ),
    width: z.number().int().positive().max(20_000),
    height: z.number().int().positive().max(20_000),
    fields: z
      .array(certificateTemplateFieldSchema)
      .max(CERTIFICATE_TEMPLATE_FIELD_KEYS.length),
  })
  .superRefine((value, ctx) => {
    if (!value.fields.some((field) => field.key === 'studentName')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fields'],
        message: 'موضع اسم الطالب مطلوب',
      });
    }
    const keys = value.fields.map((field) => field.key);
    if (new Set(keys).size !== keys.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fields'],
        message: 'لا يمكن تكرار حقل في القالب',
      });
    }
  });

export const previewCertificateTemplateSchema = upsertCertificateTemplateSchema;
export type CertificateTemplateField = z.infer<
  typeof certificateTemplateFieldSchema
>;
export type CertificateTemplateInput = z.infer<
  typeof upsertCertificateTemplateSchema
>;
export type CertificateTemplateSnapshot = CertificateTemplateInput;

export const certificateStudentNameSchema = z
  .string()
  .refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value), 'أدخل اسمًا صحيحًا')
  .transform((value) => value.normalize('NFC').replace(/\s+/gu, ' ').trim())
  .pipe(
    z
      .string()
      .min(2)
      .max(120)
      .regex(
        /^[\p{Script=Arabic}\p{Script=Latin}\p{M} .’'\-]+$/u,
        'أدخل اسمًا عربيًا أو إنجليزيًا صحيحًا',
      )
      .refine(
        (value) =>
          /\p{L}/u.test(value) &&
          !/[\p{N}\p{P}]/u.test(value.replace(/[ .’'\-]/gu, '')),
        'أدخل اسم الطالب',
      ),
  );
export const certificateClaimSchema = z.object({
  enrollmentId: z.string().uuid(),
  studentName: certificateStudentNameSchema,
  confirmed: z.literal(true),
});
