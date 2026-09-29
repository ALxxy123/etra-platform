import type {
  GuidanceContentStatus,
  GuidanceVersionAction,
} from '@etra/validators';

/**
 * دورة حياة إصدار المسار (§35 من الوثيقة):
 *
 *   DRAFT ──SUBMIT──▶ IN_REVIEW ──APPROVE──▶ APPROVED ──PUBLISH──▶ PUBLISHED ──DEPRECATE──▶ DEPRECATED
 *                       │    ▲
 *          REQUEST_CHANGES  SUBMIT
 *                       ▼    │
 *                 CHANGES_REQUESTED
 *
 * دالة نقيّة: الخدمة تسأل ثم تكتب. نشر إصدار يُوقف المنشور السابق في
 * المعاملة نفسها (الخدمة)، لأن القاعدة لا تقبل منشورَين لمسار واحد.
 */
const TRANSITIONS: Record<GuidanceVersionAction, {
  from: readonly GuidanceContentStatus[];
  to: GuidanceContentStatus;
  reasonRequired: boolean;
}> = {
  SUBMIT: { from: ['DRAFT', 'CHANGES_REQUESTED'], to: 'IN_REVIEW', reasonRequired: false },
  REQUEST_CHANGES: { from: ['IN_REVIEW'], to: 'CHANGES_REQUESTED', reasonRequired: true },
  APPROVE: { from: ['IN_REVIEW'], to: 'APPROVED', reasonRequired: false },
  PUBLISH: { from: ['APPROVED'], to: 'PUBLISHED', reasonRequired: false },
  DEPRECATE: { from: ['PUBLISHED'], to: 'DEPRECATED', reasonRequired: true },
};

export type TransitionResult =
  | { ok: true; to: GuidanceContentStatus }
  | { ok: false; error: 'INVALID_TRANSITION' | 'REASON_REQUIRED' };

export function transitionVersion(
  from: GuidanceContentStatus,
  action: GuidanceVersionAction,
  reason?: string,
): TransitionResult {
  const rule = TRANSITIONS[action];
  if (!rule.from.includes(from)) return { ok: false, error: 'INVALID_TRANSITION' };
  if (rule.reasonRequired && !reason?.trim()) return { ok: false, error: 'REASON_REQUIRED' };
  return { ok: true, to: rule.to };
}

/** المحتوى يُحرَّر في هاتين الحالتين فقط — ما سواهما قيد المراجعة أو منشور أو منتهٍ. */
export function isVersionEditable(status: GuidanceContentStatus): boolean {
  return status === 'DRAFT' || status === 'CHANGES_REQUESTED';
}

/** إصدار «مفتوح» يمنع فتح إصدار جديد للمسار نفسه (فهرس جزئي في القاعدة أيضاً). */
export function isVersionOpen(status: GuidanceContentStatus): boolean {
  return status !== 'PUBLISHED' && status !== 'DEPRECATED';
}
