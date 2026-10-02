import type { GuidanceVersionContent } from '@etra/validators';

/**
 * فحوص مستند محتوى الإصدار — دوال نقيّة بلا قاعدة.
 *
 * طبقتان مقصودتان:
 * - `contentReferenceIssues`: سلامة المراجع عند **الحفظ** — ما يجعل الإدراج
 *   ممكناً (مفاتيح فريدة، مراجع موجودة). المسودة الناقصة مقبولة.
 * - `contentCompletenessIssues`: اكتمال المحتوى عند **الإرسال للمراجعة** — ما
 *   يجعل الإصدار صالحاً للتعلّم (Rubric مجموعه ١٠٠، بلا دورات، تحدٍّ أساسي…).
 *
 * الرسائل عربية لأنها تصل الأدمن كما هي في لوحة التحرير.
 */

function duplicates(values: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) dup.add(value);
    seen.add(value);
  }
  return [...dup];
}

export function contentReferenceIssues(content: GuidanceVersionContent): string[] {
  const issues: string[] = [];

  const levelKeys = new Set(content.levels.map((level) => level.key));
  const rubricKeys = new Set(content.rubrics.map((rubric) => rubric.key));
  const skillIds = new Set(content.skills.map((skill) => skill.skillId));

  for (const key of duplicates(content.levels.map((level) => level.key))) {
    issues.push(`مفتاح المستوى «${key}» مكرّر`);
  }
  for (const key of duplicates(content.rubrics.map((rubric) => rubric.key))) {
    issues.push(`مفتاح الـRubric «${key}» مكرّر`);
  }
  for (const key of duplicates(content.milestones.map((milestone) => milestone.key))) {
    issues.push(`مفتاح المرحلة «${key}» مكرّر`);
  }
  // مفاتيح التحديات فريدة على مستوى الإصدار كله — الخطة تشير إليها بمفتاحها.
  for (const key of duplicates(
    content.milestones.flatMap((milestone) => milestone.challenges.map((c) => c.key)),
  )) {
    issues.push(`مفتاح التحدي «${key}» مكرّر`);
  }
  for (const id of duplicates(content.skills.map((skill) => skill.skillId))) {
    issues.push(`المهارة ${id} مضافة أكثر من مرة`);
  }

  for (const skill of content.skills) {
    if (skill.levelKey && !levelKeys.has(skill.levelKey)) {
      issues.push(`المهارة ${skill.skillId} تشير إلى مستوى غير موجود «${skill.levelKey}»`);
    }
  }

  const prereqPairs = content.prerequisites.map((p) => `${p.skillId}>${p.requiresSkillId}`);
  if (duplicates(prereqPairs).length > 0) issues.push('يوجد متطلب سابق مكرّر');
  for (const prereq of content.prerequisites) {
    if (prereq.skillId === prereq.requiresSkillId) {
      issues.push('مهارة لا تكون متطلباً سابقاً لنفسها');
    }
    if (!skillIds.has(prereq.skillId) || !skillIds.has(prereq.requiresSkillId)) {
      issues.push('المتطلب السابق يشير إلى مهارة ليست ضمن مهارات الإصدار');
    }
  }

  for (const milestone of content.milestones) {
    if (milestone.levelKey && !levelKeys.has(milestone.levelKey)) {
      issues.push(`المرحلة «${milestone.title}» تشير إلى مستوى غير موجود`);
    }
    if (milestone.rubricKey && !rubricKeys.has(milestone.rubricKey)) {
      issues.push(`المرحلة «${milestone.title}» تشير إلى Rubric غير موجود`);
    }
    for (const id of milestone.skillIds) {
      if (!skillIds.has(id)) {
        issues.push(`المرحلة «${milestone.title}» تشير إلى مهارة ليست ضمن مهارات الإصدار`);
      }
    }
    if (duplicates(milestone.skillIds).length > 0) {
      issues.push(`المرحلة «${milestone.title}» تكرّر مهارة`);
    }
    for (const challenge of milestone.challenges) {
      if (challenge.rubricKey && !rubricKeys.has(challenge.rubricKey)) {
        issues.push(`التحدي «${challenge.title}» يشير إلى Rubric غير موجود`);
      }
    }
  }

  return [...new Set(issues)];
}

/** دورة في رسم المتطلبات السابقة؟ (DFS بثلاثة ألوان) */
export function hasPrerequisiteCycle(
  prerequisites: GuidanceVersionContent['prerequisites'],
): boolean {
  const edges = new Map<string, string[]>();
  for (const { skillId, requiresSkillId } of prerequisites) {
    edges.set(skillId, [...(edges.get(skillId) ?? []), requiresSkillId]);
  }
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (node: string): boolean => {
    const current = state.get(node);
    if (current === 'visiting') return true;
    if (current === 'done') return false;
    state.set(node, 'visiting');
    for (const next of edges.get(node) ?? []) {
      if (visit(next)) return true;
    }
    state.set(node, 'done');
    return false;
  };
  return [...edges.keys()].some(visit);
}

export function contentCompletenessIssues(content: GuidanceVersionContent): string[] {
  const issues = contentReferenceIssues(content);

  if (content.levels.length === 0) issues.push('أضف مستوى واحداً على الأقل');
  if (content.skills.length === 0) issues.push('أضف مهارة واحدة على الأقل');
  if (content.rubrics.length === 0) issues.push('أضف Rubric واحداً على الأقل');
  if (!content.milestones.some((milestone) => milestone.isRequired)) {
    issues.push('أضف مرحلة إلزامية واحدة على الأقل');
  }

  for (const rubric of content.rubrics) {
    const total = rubric.criteria.reduce((sum, criterion) => sum + criterion.weight, 0);
    if (total !== 100) {
      issues.push(`مجموع أوزان «${rubric.title}» ${total}٪ — يجب أن يكون ١٠٠٪`);
    }
  }

  if (hasPrerequisiteCycle(content.prerequisites)) {
    issues.push('المتطلبات السابقة تكوّن حلقة — لا يمكن فتح أيٍّ من مهاراتها');
  }

  for (const milestone of content.milestones) {
    if (!milestone.rubricKey) {
      issues.push(`المرحلة «${milestone.title}» بلا Rubric تُقيَّم به`);
    }
    if (milestone.skillIds.length === 0) {
      issues.push(`المرحلة «${milestone.title}» لا تطوّر أي مهارة`);
    }
  }

  const baselines = content.milestones.flatMap((milestone) =>
    milestone.challenges.filter((challenge) => challenge.isBaseline),
  );
  if (baselines.length === 0) {
    issues.push('أضف تحدياً أساسياً (Baseline) واحداً يؤكّد مستوى البداية');
  }

  return [...new Set(issues)];
}
