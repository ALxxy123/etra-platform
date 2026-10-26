import {
  GUIDANCE_PROJECT_DEFENSE_KEY,
  guidanceEntitlementListSchema,
  type GuidanceProjectStatus,
} from '@etra/validators';

/**
 * قواعد المشروع النهائي (§20 وملحق ب) — دوال نقيّة.
 *
 * بلا دفاع (Basic/Pro):  ASSIGNED ← REVIEW ← (CHANGES_REQUESTED ⇄ REVIEW) ← PASSED
 * مع الدفاع (Ultimate):  ASSIGNED ← DESIGN_REVIEW ← (DESIGN_CHANGES ⇄ DESIGN_REVIEW) ← BUILDING
 *                        ← REVIEW ← (CHANGES_REQUESTED ⇄ REVIEW) ← DEFENSE ← PASSED
 */

export type ProjectStage = 'DESIGN' | 'BUILD';

export interface ProjectGates {
  requiresDesign: boolean;
  requiresDefense: boolean;
}

/** بوابتا التصميم والدفاع من لقطة استحقاقات الباقة: `project.defense` يفعّلهما معاً. */
export function projectGates(snapshot: unknown): ProjectGates {
  const parsed = guidanceEntitlementListSchema.safeParse(snapshot);
  const defense = parsed.success && (parsed.data.find((e) => e.key === GUIDANCE_PROJECT_DEFENSE_KEY)?.value ?? 0) > 0;
  return { requiresDesign: defense, requiresDefense: defense };
}

/** وصف المشروع يُعدَّل ما لم يسلّم الطالب شيئاً — بعدها هو المرجع الذي قُيّم عليه. */
export const canEditBrief = (status: GuidanceProjectStatus, submissions: number) => status === 'ASSIGNED' && submissions === 0;

export type ProjectSubmitBlock = 'NOT_OPEN' | 'PENDING_REVIEW' | 'PASSED' | null;

export function designSubmitBlock(project: { status: GuidanceProjectStatus; requiresDesign: boolean }): ProjectSubmitBlock {
  if (!project.requiresDesign) return 'NOT_OPEN';
  if (project.status === 'DESIGN_REVIEW') return 'PENDING_REVIEW';
  return project.status === 'ASSIGNED' || project.status === 'DESIGN_CHANGES' ? null : 'NOT_OPEN';
}

/**
 * تسليم التنفيذ: بعد اعتماد التصميم إن وُجدت بوابته، أو مباشرة بعد الإسناد، أو بعد
 * طلب تعديل. التسليم الأول بلا مقابل، وكل إعادة بعده تستهلك دورة من الباقة.
 */
export function buildSubmitBlock(project: { status: GuidanceProjectStatus; requiresDesign: boolean }): ProjectSubmitBlock {
  switch (project.status) {
    case 'PASSED':
    case 'DEFENSE':
      return 'PASSED';
    case 'REVIEW':
      return 'PENDING_REVIEW';
    case 'BUILDING':
    case 'CHANGES_REQUESTED':
      return null;
    case 'ASSIGNED':
      return project.requiresDesign ? 'NOT_OPEN' : null;
    default:
      return 'NOT_OPEN';
  }
}

/** إعادة التسليم (المحاولة الثانية فما بعد) هي التي تُخصم من `project.resubmission_cycles`. */
export const usesCycle = (attempt: number) => attempt > 1;

export const canReviewStage = (stage: ProjectStage, status: GuidanceProjectStatus) =>
  stage === 'DESIGN' ? status === 'DESIGN_REVIEW' : status === 'REVIEW';

/** حالة المشروع بعد المراجعة. قبول التنفيذ يذهب للدفاع إن شملته الباقة، وإلا فاجتياز. */
export function statusAfterReview(
  stage: ProjectStage,
  decision: 'PASSED' | 'CHANGES_REQUESTED',
  requiresDefense: boolean,
): GuidanceProjectStatus {
  if (stage === 'DESIGN') return decision === 'PASSED' ? 'BUILDING' : 'DESIGN_CHANGES';
  if (decision === 'CHANGES_REQUESTED') return 'CHANGES_REQUESTED';
  return requiresDefense ? 'DEFENSE' : 'PASSED';
}
