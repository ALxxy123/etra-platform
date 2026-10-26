import type { GuidanceMilestoneStatus } from '@etra/validators';

/**
 * آلة حالات المرحلة (§17) وقواعد المحاولات والاجتياز (§18) — دوال نقيّة.
 *
 * LOCKED ← AVAILABLE ← IN_PROGRESS ← SUBMITTED ← UNDER_REVIEW ← (CHANGES_REQUESTED | PASSED)
 */

export interface OrderedProgress {
  id: string;
  status: GuidanceMilestoneStatus;
}

/**
 * ما يتغيّر بعد اعتماد خطة أو اجتياز مرحلة: أول مرحلة غير مجتازة بترتيب الخطة تُفتح،
 * ومرحلة «متاحة» لم يبدأها الطالب وصارت بعد غيرها تُقفل. ما بدأه الطالب لا يُمسّ.
 */
export function unlockChanges(rows: OrderedProgress[]): { id: string; from: GuidanceMilestoneStatus; to: GuidanceMilestoneStatus }[] {
  const changes: { id: string; from: GuidanceMilestoneStatus; to: GuidanceMilestoneStatus }[] = [];
  const firstOpen = rows.findIndex((r) => r.status !== 'PASSED');
  rows.forEach((row, index) => {
    if (index === firstOpen && row.status === 'LOCKED') changes.push({ id: row.id, from: 'LOCKED', to: 'AVAILABLE' });
    if (index !== firstOpen && row.status === 'AVAILABLE') changes.push({ id: row.id, from: 'AVAILABLE', to: 'LOCKED' });
  });
  return changes;
}

export const canStart = (status: GuidanceMilestoneStatus) => status === 'AVAILABLE';

export type SubmitBlock = 'NOT_OPEN' | 'PENDING_REVIEW' | 'PASSED' | 'NO_ATTEMPTS' | null;

/** التسليم بعد البدء أو بعد طلب تعديل، وما بقيت محاولة. نفاد المحاولات لا يُقفل التعلّم — يطلب تدخل المرشد. */
export function submitBlock(status: GuidanceMilestoneStatus, attemptsUsed: number, attemptsAllowed: number): SubmitBlock {
  if (status === 'PASSED') return 'PASSED';
  if (status === 'SUBMITTED' || status === 'UNDER_REVIEW') return 'PENDING_REVIEW';
  if (status !== 'IN_PROGRESS' && status !== 'CHANGES_REQUESTED') return 'NOT_OPEN';
  return attemptsUsed >= attemptsAllowed ? 'NO_ATTEMPTS' : null;
}

export const canReview = (status: GuidanceMilestoneStatus) => status === 'SUBMITTED' || status === 'UNDER_REVIEW';

/**
 * هل يجوز «اجتاز»؟ بلا Rubric يقرّر المرشد. ومعه: كل معيار حرج مستوفى والدرجة لا
 * تقلّ عن حدّ النجاح (AC-07) — المرشد لا يُجيز ما لا يجيزه معيار المسار.
 */
export function passAllowed(
  result: { scorePercent: number | null; criticalMet: boolean | null },
  passingScore: number | null,
): { ok: true } | { ok: false; error: string } {
  if (result.scorePercent === null || passingScore === null) return { ok: true };
  if (result.criticalMet === false) return { ok: false, error: 'معيار حرج غير مستوفى — لا تُجاز المرحلة قبل استيفائه' };
  if (result.scorePercent < passingScore) {
    return { ok: false, error: `الدرجة ${result.scorePercent}٪ دون حدّ النجاح ${passingScore}٪` };
  }
  return { ok: true };
}

/**
 * مستوى الدليل الذي يثبته اجتياز مرحلة (سلّم §07 من ١ إلى ٥): تنفيذ مستقل ضمن سيناريو
 * محدد = ٣، وبدرجة ٩٠٪ فأعلى = ٤، ولا يتجاوز المستوى المستهدف للمهارة في المسار.
 */
export function evidenceLevel(scorePercent: number | null, targetLevel: number): number {
  const reached = scorePercent !== null && scorePercent >= 90 ? 4 : 3;
  return Math.max(1, Math.min(reached, targetLevel));
}

/** مستوى المهارة الحالي = أعلى دليل؛ بلا دليل ⇒ `null` («غير مقاس» لا صفر). */
export function skillLevel(evidenceLevels: number[]): number | null {
  return evidenceLevels.length === 0 ? null : Math.max(...evidenceLevels);
}
