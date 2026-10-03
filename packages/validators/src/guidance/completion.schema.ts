import { z } from 'zod';
import type { GuidancePackageTier } from './package.schema.js';

/**
 * التخرج والشهادة والتقارير (§21). الشهادة تصدر باكتمال الشروط لا بانتهاء المدة ولا
 * بسداد الرسوم: المراحل الإلزامية، والمشروع، والتقييم الختامي، وحسم أي اعتراض.
 */
export const GUIDANCE_CERTIFICATE_KINDS = ['GUIDANCE', 'SPRINT'] as const;
export type GuidanceCertificateKind = (typeof GUIDANCE_CERTIFICATE_KINDS)[number];

/** الاسم كما في الوثيقة — بلا كلمة «معتمدة»: لا سند اعتماد لها. */
export const GUIDANCE_CERTIFICATE_TITLES: Record<GuidanceCertificateKind, string> = {
  GUIDANCE: 'شهادة إتمام ETRA Guidance',
  SPRINT: 'شهادة إتمام Sprint',
};

/** باقة Basic تمنح «شهادة إتمام Sprint»، وما فوقها «شهادة إتمام ETRA Guidance». */
export function certificateKindForTier(tier: GuidancePackageTier): GuidanceCertificateKind {
  return tier === 'BASIC' ? 'SPRINT' : 'GUIDANCE';
}

/** رمز التحقق: ١٦ حرفاً من أبجدية بلا حروف ملتبسة (لا 0/O ولا 1/I/L). */
export const GUIDANCE_VERIFY_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const GUIDANCE_VERIFY_CODE_LENGTH = 16;
export const guidanceVerifyCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(new RegExp(`^[${GUIDANCE_VERIFY_CODE_ALPHABET}]{${GUIDANCE_VERIFY_CODE_LENGTH}}$`), 'رمز تحقق غير صالح');

/** التقييم الختامي يسجّله المرشد المعيَّن — به تكتمل شروط التخرج وتصدر الشهادة. */
export const recordGuidanceFinalAssessmentSchema = z.object({
  /** ما أنجزه الطالب والمخرجات التي يستطيع عرضها. */
  summary: z.string().trim().min(30, 'لخّص ما أنجزه الطالب').max(3000),
  developmentPoints: z.string().trim().min(20, 'اذكر نقاط التطوير').max(3000),
  /** أسئلة التحقق من الفهم ونتيجتها — تُغني عنها نتيجة الدفاع حين تشمله الباقة. */
  verification: z.string().trim().min(20, 'سجّل أسئلة التحقق ونتيجتها').max(3000).optional(),
  /** الاستعداد المهني والتوصية التالية — لباقة Ultimate. */
  readiness: z.string().trim().min(20).max(3000).optional(),
  recommendation: z.string().trim().min(20).max(2000).optional(),
});
export type RecordGuidanceFinalAssessmentInput = z.infer<typeof recordGuidanceFinalAssessmentSchema>;

export const revokeGuidanceCertificateSchema = z.object({
  reason: z.string().trim().min(10, 'اكتب سبب الإلغاء').max(1000),
});
export type RevokeGuidanceCertificateInput = z.infer<typeof revokeGuidanceCertificateSchema>;
