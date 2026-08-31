import type { BadgeConditionType, BadgeOperator } from '@prisma/client';
import { compare, type MetricValue } from './badge-operators';

/**
 * تقييم استحقاق الأوسمة — خالص بلا قاعدة بيانات، فكل الحالات الحدّية قابلة
 * للاختبار مباشرةً.
 *
 * الفصل عن `BadgesService` مقصود: الخدمة تجلب وتكتب، وهذه تقرّر. وقرار
 * «من يستحقّ» هو ما يجب أن يكون مغطّى باختبارات شاملة، لا ما يحيط به.
 */

/** ما يحتاجه التقييم من القاعدة — لا الصفّ كاملاً. */
export type EvaluableRule = {
  badgeId: string;
  conditionType: BadgeConditionType;
  operator: BadgeOperator;
  conditionValue: string;
};

/** قيم المقاييس محسوبة مسبقاً، مقياس واحد لكل نوع. */
export type MetricMap = Partial<Record<BadgeConditionType, MetricValue>>;

/**
 * يجمع القواعد حسب الوسام.
 *
 * التجميع ضروري لأن دلالة القواعد **(و) داخل الوسام الواحد**: وسام بشرطين
 * لا يُمنح إلا بتحقّقهما معاً.
 */
export function groupByBadge(
  rules: EvaluableRule[],
): Map<string, EvaluableRule[]> {
  const grouped = new Map<string, EvaluableRule[]>();
  for (const rule of rules) {
    const existing = grouped.get(rule.badgeId);
    if (existing) existing.push(rule);
    else grouped.set(rule.badgeId, [rule]);
  }
  return grouped;
}

/**
 * كل المقاييس التي تحتاجها هذه القواعد، **بلا تكرار**.
 *
 * هذه هي نقطة تفادي N+1 كاملةً: عشرة أوسمة تشترط «عدد الدورات المكتملة»
 * تنتج مقياساً واحداً يُحسب باستعلام واحد، لا عشرة استعلامات.
 */
export function requiredMetrics(rules: EvaluableRule[]): BadgeConditionType[] {
  return [...new Set(rules.map((rule) => rule.conditionType))];
}

/**
 * هل يستحقّ المستخدم هذا الوسام؟ **كل** قواعده يجب أن تمرّ.
 *
 * مجموعة قواعد فارغة تُرجع `false` لا `true`: `every` على مصفوفة فارغة صحيحة
 * منطقياً، لكن وساماً بلا شرط يعني وساماً يُمنح للجميع فور أي حدث — وهو
 * دائماً خطأ إعداد لا نيّة.
 *
 * ومقياس غائب من الخريطة (فشل حسابه) يُسقط الاستحقاق بدل أن يُفترض صفراً:
 * الصفر قيمة صالحة قد تمرّ شرطاً مثل `LTE 0`.
 */
export function isEligible(
  rules: EvaluableRule[],
  metrics: MetricMap,
): boolean {
  if (rules.length === 0) return false;
  return rules.every((rule) => {
    const actual = metrics[rule.conditionType];
    if (actual === undefined) return false;
    return compare(rule.operator, actual, rule.conditionValue);
  });
}

/** معرّفات الأوسمة المستحقّة من بين المرشّحة. */
export function eligibleBadgeIds(
  grouped: Map<string, EvaluableRule[]>,
  metrics: MetricMap,
): string[] {
  const ids: string[] = [];
  for (const [badgeId, rules] of grouped) {
    if (isEligible(rules, metrics)) ids.push(badgeId);
  }
  return ids;
}
