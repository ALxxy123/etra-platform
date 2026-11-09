import { createZodDto } from "nestjs-zod";
import { z } from "zod";

const text = (max: number) => z.string().trim().max(max).default("");
const email = z
  .string()
  .trim()
  .toLowerCase()
  .email("عنوان البريد غير صحيح")
  .max(254);
const httpsLink = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => {
    if (!value) return true;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  }, "استخدم رابط HTTPS صالحًا دون بيانات دخول")
  .default("");

export const mailDraftSchema = z
  .object({
    subject: text(200),
    preheader: text(200),
    subtitle: text(200),
    greeting: text(200),
    body: text(30_000),
    actionText: text(2000),
    ctaLabel: text(100),
    ctaUrl: httpsLink,
    recipients: z
      .array(email)
      .max(100, "الحد الأقصى 100 مستلم")
      .default([])
      .transform((items) => [...new Set(items)]),
  })
  .strict()
  .refine((value) => Boolean(value.ctaLabel) === Boolean(value.ctaUrl), {
    message: "أكمل نص الزر ورابطه معًا أو اتركهما فارغين",
    path: ["ctaUrl"],
  });
export const readyDraftSchema = mailDraftSchema.refine(
  (draft) => Boolean(draft.subject && draft.body && draft.recipients.length),
  "أكمل موضوع الرسالة ومحتواها وأضف مستلمًا واحدًا على الأقل",
);
export type MailDraft = z.output<typeof mailDraftSchema>;
export class MailDraftDto extends createZodDto(mailDraftSchema) {}
const revisionSchema = z.number().int().min(0).max(2_147_483_646);
export class MailUpdateDto extends createZodDto(
  z.object({ draft: mailDraftSchema, revision: revisionSchema }).strict(),
) {}
export class MailSendDto extends createZodDto(
  z.object({ revision: revisionSchema }).strict(),
) {}
export class MailDeleteDto extends createZodDto(
  z
    .object({ revision: z.coerce.number().int().min(0).max(2_147_483_646) })
    .strict(),
) {}
export class MailTestDto extends createZodDto(
  z.object({ draft: mailDraftSchema, email }).strict(),
) {}
export class MailListDto extends createZodDto(
  z
    .object({
      folder: z.enum(["ALL", "DRAFT", "SENT", "FAILED"]).default("ALL"),
      search: z.string().trim().max(200).default(""),
      page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    })
    .strict(),
) {}
