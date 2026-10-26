import { z } from 'zod';

/**
 * أسئلة الطالب لمرشده ومستويات الخدمة (§32). الباقة تحدّد المهلة بساعات العمل
 * (`mentor.response_business_hours`) وهل السؤال مرتبط بمرحلة أو مراسلة مباشرة
 * (`mentor.direct_messaging`). العدّاد يحتسب ساعات العمل وحدها، ويتوقف حين يطلب
 * المرشد معلومة لازمة من الطالب ويُستأنف عند ردّه.
 */
export const GUIDANCE_INQUIRY_STATUSES = ['WAITING_MENTOR', 'WAITING_STUDENT', 'ANSWERED', 'CLOSED'] as const;
export type GuidanceInquiryStatus = (typeof GUIDANCE_INQUIRY_STATUSES)[number];

export const GUIDANCE_INQUIRY_STATUS_LABELS: Record<GuidanceInquiryStatus, string> = {
  WAITING_MENTOR: 'بانتظار المرشد',
  WAITING_STUDENT: 'بانتظار ردّك',
  ANSWERED: 'أُجيب',
  CLOSED: 'مغلق',
};

export const GUIDANCE_INQUIRY_MESSAGE_KINDS = ['QUESTION', 'REPLY', 'INFO_REQUEST', 'FOLLOW_UP'] as const;
export type GuidanceInquiryMessageKind = (typeof GUIDANCE_INQUIRY_MESSAGE_KINDS)[number];

/** مفتاحا الباقة: مهلة الردّ بساعات العمل، والمراسلة المباشرة (بلا ربط بمرحلة). */
export const GUIDANCE_RESPONSE_HOURS_KEY = 'mentor.response_business_hours';
export const GUIDANCE_DIRECT_MESSAGING_KEY = 'mentor.direct_messaging';

/** ساعات العمل المعتمدة لمستوى الخدمة: الأحد–الخميس، ٠٩:٠٠–١٧:٠٠ بتوقيت الرياض. */
export const GUIDANCE_SLA_WORKDAY = { startHour: 9, endHour: 17, days: [0, 1, 2, 3, 4] } as const;

const body = z.string().trim().min(10, 'اكتب سؤالك بما يكفي ليُجاب').max(4000);

export const askGuidanceInquirySchema = z.object({
  /** إلزامي ما لم تشمل الباقة المراسلة المباشرة. */
  milestoneId: z.string().uuid().optional(),
  subject: z.string().trim().min(5, 'اكتب عنواناً قصيراً للسؤال').max(160),
  body,
});
export type AskGuidanceInquiryInput = z.infer<typeof askGuidanceInquirySchema>;

export const guidanceInquiryMessageSchema = z.object({ body });
export type GuidanceInquiryMessageInput = z.infer<typeof guidanceInquiryMessageSchema>;

/** قائمة الإجازات الرسمية المستثناة من ساعات العمل: تواريخ `YYYY-MM-DD` بفواصل. */
export const guidanceHolidaysSchema = z
  .string()
  .trim()
  .max(4000)
  .regex(/^(\d{4}-\d{2}-\d{2})(\s*,\s*\d{4}-\d{2}-\d{2})*$|^$/, 'تواريخ بصيغة 2026-09-23 تفصلها فواصل');

export function parseGuidanceHolidays(value: string): string[] {
  return value
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean);
}
