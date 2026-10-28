import type { GuidanceRiskSeverity, GuidanceRiskType } from '@etra/validators';

/**
 * لوحة الإدارة (§34): السعة والتعثّر ومستوى الخدمة وحجم ما قُدّم — دوال نقيّة.
 * كل رقم مما يعرفه الخادم فعلاً؛ التكلفة تقدير معلن الأساس، و`null` حين لا أساس له.
 */

export type Load = 'FREE' | 'NEAR' | 'FULL';

/** حمل المرشد من سعته: ممتلئ عند بلوغها، وقريب من ٨٠٪. */
export function loadState(load: number, max: number): Load {
  if (max <= 0 || load >= max) return 'FULL';
  return load / max >= 0.8 ? 'NEAR' : 'FREE';
}

/** نسبة مئوية صحيحة، أو `null` بلا مقام — لا «٠٪» لما لم يُقَس. */
export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

/**
 * تكلفة الجلسات المنفَّذة: دقائقها × تكلفة ساعة المرشد المحدّدة في الإعدادات.
 * `null` والتكلفة غير محدّدة — لا تقدير بلا أساس. لا تشمل وقت المراجعة والردود.
 */
export function sessionCost(minutes: number, hourRate: number): number | null {
  if (hourRate <= 0) return null;
  return Math.round((minutes / 60) * hourRate * 100) / 100;
}

export interface RiskCount {
  type: GuidanceRiskType;
  severity: GuidanceRiskSeverity;
  count: number;
}

/** تنبيهات التعثّر المفتوحة: المجموع، وما يحتاج تدخّلاً، وتوزيعها بالنوع (الأكثر أولاً). */
export function riskSummary(rows: RiskCount[]) {
  const byType = new Map<GuidanceRiskType, number>();
  for (const row of rows) byType.set(row.type, (byType.get(row.type) ?? 0) + row.count);
  return {
    open: rows.reduce((sum, r) => sum + r.count, 0),
    high: rows.filter((r) => r.severity === 'HIGH').reduce((sum, r) => sum + r.count, 0),
    byType: [...byType.entries()].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count),
  };
}
