import { z } from 'zod';

/**
 * اكتشاف التعثّر والتدخّل (§33). الإشارات تنبيه للفريق لا حكم على الطالب: لكل تنبيه نوع وسبب
 * ودليل ومالك إجراء وموعد متابعة وحالة حل. الطالب لا يرى هذه التسميات — تصله لغة مساعدة.
 */
export const GUIDANCE_RISK_TYPES = ['INACTIVITY', 'FAILED_ATTEMPTS', 'MISSED_SESSIONS', 'RUSHED_WEAK_EVIDENCE', 'PROJECT_LATE'] as const;
export type GuidanceRiskType = (typeof GUIDANCE_RISK_TYPES)[number];

export const GUIDANCE_RISK_TYPE_LABELS: Record<GuidanceRiskType, string> = {
  INACTIVITY: 'غياب نشاط',
  FAILED_ATTEMPTS: 'محاولات غير ناجحة',
  MISSED_SESSIONS: 'غياب عن الجلسات',
  RUSHED_WEAK_EVIDENCE: 'إنجاز سريع بأدلة ضعيفة',
  PROJECT_LATE: 'تأخّر المشروع',
};

export const GUIDANCE_RISK_SEVERITIES = ['ATTENTION', 'HIGH'] as const;
export type GuidanceRiskSeverity = (typeof GUIDANCE_RISK_SEVERITIES)[number];

/** للفريق وحده — لا تُعرض على الطالب. */
export const GUIDANCE_RISK_SEVERITY_LABELS: Record<GuidanceRiskSeverity, string> = {
  ATTENTION: 'يحتاج انتباهاً',
  HIGH: 'يحتاج تدخّلاً',
};

export const GUIDANCE_RISK_STATUSES = ['OPEN', 'RESOLVED'] as const;
export type GuidanceRiskStatus = (typeof GUIDANCE_RISK_STATUSES)[number];

export const GUIDANCE_RISK_INTERVENTIONS = ['REMINDER', 'SIMPLER_TASK', 'PREREQUISITE_REVIEW', 'PLAN_ADJUSTMENT', 'SESSION', 'OTHER'] as const;
export type GuidanceRiskIntervention = (typeof GUIDANCE_RISK_INTERVENTIONS)[number];

export const GUIDANCE_RISK_INTERVENTION_LABELS: Record<GuidanceRiskIntervention, string> = {
  REMINDER: 'تذكير',
  SIMPLER_TASK: 'مهمة أبسط',
  PREREQUISITE_REVIEW: 'مراجعة المتطلبات السابقة',
  PLAN_ADJUSTMENT: 'تعديل واقعي للخطة',
  SESSION: 'جلسة ضمن الرصيد',
  OTHER: 'إجراء آخر',
};

/** إغلاق التنبيه: التدخّل الذي تمّ وما حدث — لا يُغلق بلا توثيق. */
export const resolveGuidanceRiskSchema = z.object({
  intervention: z.enum(GUIDANCE_RISK_INTERVENTIONS),
  note: z.string().trim().min(10, 'وثّق ما فعلته وما اتفقت عليه مع الطالب').max(2000),
});
export type ResolveGuidanceRiskInput = z.infer<typeof resolveGuidanceRiskSchema>;

/** تأجيل المتابعة إلى يوم محدد مع ما تمّ حتى الآن. */
export const followUpGuidanceRiskSchema = z.object({
  followUpOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'اختر يوم المتابعة'),
  note: z.string().trim().min(5, 'اكتب ما تمّ حتى الآن').max(1000),
});
export type FollowUpGuidanceRiskInput = z.infer<typeof followUpGuidanceRiskSchema>;
