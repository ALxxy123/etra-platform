import { GUIDANCE_CRITICAL_MIN_LEVEL, type GuidanceCriterionScore } from '@etra/validators';

/**
 * قواعد التحدي الأساسي والخطة — دوال نقيّة تُختبر بلا قاعدة، ويستعملها الخادم وحده.
 */

export interface RubricCriterion {
  id: string;
  title: string;
  weight: number;
  isCritical: boolean;
}

export interface ScoredCriterion extends RubricCriterion {
  level: number;
  note?: string;
}

export type RubricResult =
  | { ok: true; rows: ScoredCriterion[]; scorePercent: number | null; criticalMet: boolean | null }
  | { ok: false; error: string };

/**
 * درجة الـRubric: كل معيار بدرجته (٠–٤ ⇒ ٢٥٪ للدرجة) مرجّحاً بوزنه، والحرج مستوفى
 * من «مقبول». لا Rubric ⇒ لا درجة (لا صفر مختلق). كل معيار يُقيَّم مرة واحدة.
 */
export function scoreRubric(criteria: RubricCriterion[], scores: GuidanceCriterionScore[]): RubricResult {
  if (criteria.length === 0) {
    return scores.length === 0
      ? { ok: true, rows: [], scorePercent: null, criticalMet: null }
      : { ok: false, error: 'لا معايير لهذا التحدي' };
  }
  const known = new Map(criteria.map((c) => [c.id, c]));
  const seen = new Set<string>();
  for (const s of scores) {
    if (!known.has(s.criterionId)) return { ok: false, error: 'معيار لا يخصّ هذا التحدي' };
    if (seen.has(s.criterionId)) return { ok: false, error: 'معيار مكرّر' };
    seen.add(s.criterionId);
  }
  if (seen.size !== criteria.length) return { ok: false, error: 'قيّم كل معايير الـRubric' };
  const byId = new Map(scores.map((s) => [s.criterionId, s]));
  const rows = criteria.map((c) => ({ ...c, level: byId.get(c.id)!.level, note: byId.get(c.id)!.note }));
  const totalWeight = rows.reduce((sum, r) => sum + r.weight, 0) || 1;
  const scorePercent = Math.round(rows.reduce((sum, r) => sum + r.weight * r.level * 25, 0) / totalWeight);
  const criticalMet = rows.every((r) => !r.isCritical || r.level >= GUIDANCE_CRITICAL_MIN_LEVEL);
  return { ok: true, rows, scorePercent, criticalMet };
}

export interface TemplateMilestone {
  id: string;
  position: number;
  title: string;
  estimatedHours: number;
  isRequired: boolean;
  /** ترتيب مستوى المرحلة في المسار، أو `null` لمرحلة بلا مستوى. */
  levelPosition: number | null;
}

/** ما قبل مستوى البداية متقَن بالتحدي الأساسي؛ ما بعده (وما بلا مستوى) في الخطة. */
const inScope = (m: TemplateMilestone, startLevelPosition: number) =>
  m.levelPosition === null || m.levelPosition >= startLevelPosition;

/** بنود الخطة الأولى من قالب المسار — يحرّرها المرشد بعدها. */
export function defaultPlanItems(milestones: TemplateMilestone[], startLevelPosition: number): TemplateMilestone[] {
  return [...milestones].filter((m) => inScope(m, startLevelPosition)).sort((a, b) => a.position - b.position);
}

/**
 * ما يمنع حفظ الخطة: مرحلة من خارج إصدار مسار الطالب، أو مكرّرة، أو مرحلة إلزامية
 * في نطاقه حُذفت — الخطة تكيّف القالب ولا تُسقط شروط المسار (§16).
 */
export function planItemIssues(
  chosen: string[],
  milestones: TemplateMilestone[],
  startLevelPosition: number,
): string[] {
  const issues: string[] = [];
  const known = new Map(milestones.map((m) => [m.id, m]));
  if (chosen.some((id) => !known.has(id))) issues.push('مرحلة لا تخصّ إصدار مسار الطالب');
  if (new Set(chosen).size !== chosen.length) issues.push('مرحلة مكرّرة في الخطة');
  const picked = new Set(chosen);
  for (const m of milestones) {
    if (m.isRequired && inScope(m, startLevelPosition) && !picked.has(m.id)) {
      issues.push(`«${m.title}» إلزامية في المسار ولا تُحذف من الخطة`);
    }
  }
  return issues;
}

/** الحمل الأسبوعي مقابل مدة الباقة — تنبيه للطرفين لا منع (§16: لا التزامات إضافية). */
export function planLoad(
  totalHours: number,
  weeklyHours: number | null,
  durationWeeks: number,
): { totalHours: number; weeksNeeded: number | null; fits: boolean | null } {
  if (!weeklyHours || weeklyHours <= 0) return { totalHours, weeksNeeded: null, fits: null };
  const weeksNeeded = Math.ceil(totalHours / weeklyHours);
  return { totalHours, weeksNeeded, fits: weeksNeeded <= durationWeeks };
}

/** نهاية مدة الباقة من لحظة اعتماد الخطة. */
export function enrollmentEndsAt(startsAt: Date, durationWeeks: number): Date {
  return new Date(startsAt.getTime() + durationWeeks * 7 * 86_400_000);
}
