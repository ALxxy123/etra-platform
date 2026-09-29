import type {
  BankQuestion,
  PublicQuestion,
  QuestionSnapshot,
  TrackSkillContext,
} from './assessment-types';

/**
 * اختيار أسئلة المحاولة — دوال نقيّة؛ العشوائية تُحقن (`random`) فتُختبر.
 *
 * - الأسئلة المتكافئة تتشارك `variantGroup`: يُختار من كل مجموعة نسخة واحدة،
 *   ويُفضَّل ما لم يره الطالب في محاولاته السابقة (§15: نسخ متكافئة عند الإعادة).
 * - لكل مهارة ثلاث مجموعات على الأكثر، أولها سيناريو قرار إن وُجد — الاختيار
 *   المتعدد وحده لا يكفي حكماً على التطبيق.
 */

export const MAX_GROUPS_PER_SKILL = 3;
export const MAX_SKILL_QUESTIONS = 30;
export const MAX_EXPLORATION_QUESTIONS = 8;

type Random = () => number;

function groupsOf(questions: BankQuestion[]): Map<string, BankQuestion[]> {
  const groups = new Map<string, BankQuestion[]>();
  for (const question of questions) {
    groups.set(question.variantGroup, [...(groups.get(question.variantGroup) ?? []), question]);
  }
  return groups;
}

/** نسخة من المجموعة: غير المرئي أولاً، وعشوائياً بينها. */
function pickVariant(variants: BankQuestion[], seen: Set<string>, random: Random): BankQuestion {
  const unseen = variants.filter((v) => !seen.has(v.id));
  const pool = unseen.length > 0 ? unseen : variants;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!;
}

export function selectSkillQuestions(
  bank: BankQuestion[],
  skills: TrackSkillContext[],
  seenQuestionIds: Iterable<string>,
  random: Random = Math.random,
): QuestionSnapshot[] {
  const seen = new Set(seenQuestionIds);
  const selected: QuestionSnapshot[] = [];

  for (const skill of skills) {
    const forSkill = bank.filter(
      (q) => q.skillId === skill.skillId && (q.kind === 'KNOWLEDGE' || q.kind === 'SCENARIO'),
    );
    const groups = [...groupsOf(forSkill).values()].map((variants) => ({
      variants,
      kind: variants[0]!.kind,
      difficulty: Math.min(...variants.map((v) => v.difficulty ?? 1)),
      group: variants[0]!.variantGroup,
    }));
    groups.sort((a, b) => a.difficulty - b.difficulty || a.group.localeCompare(b.group));

    const chosen: typeof groups = [];
    const scenario = groups.find((g) => g.kind === 'SCENARIO');
    if (scenario) chosen.push(scenario);
    for (const group of groups) {
      if (chosen.length >= MAX_GROUPS_PER_SKILL) break;
      if (!chosen.includes(group)) chosen.push(group);
    }
    chosen.sort((a, b) => a.difficulty - b.difficulty || a.group.localeCompare(b.group));

    for (const group of chosen) {
      selected.push({ ...pickVariant(group.variants, seen, random), stage: 'SKILLS' });
    }
  }

  return selected.slice(0, MAX_SKILL_QUESTIONS);
}

export function selectExplorationQuestions(
  bank: BankQuestion[],
  seenQuestionIds: Iterable<string>,
  random: Random = Math.random,
): QuestionSnapshot[] {
  const seen = new Set(seenQuestionIds);
  const groups = [...groupsOf(bank.filter((q) => q.kind === 'EXPLORATION')).entries()].sort(
    ([a], [b]) => a.localeCompare(b),
  );
  return groups
    .slice(0, MAX_EXPLORATION_QUESTIONS)
    .map(([, variants]) => ({ ...pickVariant(variants, seen, random), stage: 'EXPLORATION' as const }));
}

/** ما يُرسل للمتصفح: لا `correct` ولا `score` ولا `trackWeights`. */
export function toPublicQuestion(
  question: QuestionSnapshot,
  skillNames: ReadonlyMap<string, string>,
): PublicQuestion {
  return {
    id: question.id,
    kind: question.kind,
    stage: question.stage,
    prompt: question.prompt,
    skillName: question.skillId ? (skillNames.get(question.skillId) ?? null) : null,
    options: question.options.map(({ key, text }) => ({ key, text })),
  };
}
