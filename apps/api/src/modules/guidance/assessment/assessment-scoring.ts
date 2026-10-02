import type { GuidanceSkillConfidence } from '@etra/validators';
import type {
  ExplorationOption,
  GuidanceBrief,
  KnowledgeOption,
  QuestionSnapshot,
  ScenarioOption,
  SkillResult,
  TrackContext,
} from './assessment-types';

/**
 * قواعد التصحيح (الإصدار v1) — دوال نقيّة. القرار النهائي بعد الدفع للتشخيص
 * البشري والتحدي الأساسي (§15)؛ هذا تقرير مبدئي وتوصية لا حكم.
 *
 * لكل مهارة:
 * - المعرفة = نسبة الإجابات الصحيحة في أسئلة المعرفة.
 * - التطبيق = متوسط درجات سيناريوهات القرار.
 * - الجمع = ٠٫٤ معرفة + ٠٫٦ تطبيق (التطبيق أثقل)، أو أحدهما إن غاب الآخر.
 * - المستوى = الجمع × أعلى صعوبة سُئل عنها (مقرّباً، بين ١ وتلك الصعوبة):
 *   لا يُدّعى مستوى أعلى مما سُئل عنه.
 * - بلا سيناريو يُسقف المستوى عند ٢: الاختيار المتعدد وحده لا يحكم بالتقدّم.
 * - بلا أي إجابة: «غير مقاس» — لا صفر يوحي بالفشل (§06).
 */

export const KNOWLEDGE_WEIGHT = 0.4;
export const APPLICATION_WEIGHT = 0.6;
export const KNOWLEDGE_ONLY_LEVEL_CAP = 2;

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
const percent = (value: number | null) => (value === null ? null : Math.round(value * 100));

export function scoreSkills(
  questions: QuestionSnapshot[],
  answers: ReadonlyMap<string, string>,
  track: TrackContext,
): SkillResult[] {
  return track.skills.map((skill) => {
    const asked = questions.filter((q) => q.stage === 'SKILLS' && q.skillId === skill.skillId);
    const answered = asked.filter((q) => answers.has(q.id));

    const knowledge = answered
      .filter((q) => q.kind === 'KNOWLEDGE')
      .map((q) => {
        const option = (q.options as KnowledgeOption[]).find((o) => o.key === answers.get(q.id));
        return option?.correct ? 1 : 0;
      });
    const application = answered
      .filter((q) => q.kind === 'SCENARIO')
      .map((q) => (q.options as ScenarioOption[]).find((o) => o.key === answers.get(q.id))?.score ?? 0);

    const k = knowledge.length > 0 ? mean(knowledge) : null;
    const a = application.length > 0 ? mean(application) : null;

    if (k === null && a === null) {
      return {
        skillId: skill.skillId,
        name: skill.name,
        targetLevel: skill.targetLevel,
        status: 'UNMEASURED',
        estimatedLevel: null,
        knowledge: null,
        application: null,
        confidence: null,
        answered: 0,
      };
    }

    const combined =
      a === null ? k! : k === null ? a : KNOWLEDGE_WEIGHT * k + APPLICATION_WEIGHT * a;
    const maxDifficulty = Math.max(...answered.map((q) => q.difficulty ?? 1));
    let level = Math.min(maxDifficulty, Math.max(1, Math.round(combined * maxDifficulty)));
    if (a === null) level = Math.min(level, KNOWLEDGE_ONLY_LEVEL_CAP);

    const both = k !== null && a !== null;
    const confidence: GuidanceSkillConfidence =
      answered.length >= 3 && both ? 'HIGH' : (answered.length >= 2 && both) || answered.length >= 3 ? 'MEDIUM' : 'LOW';

    return {
      skillId: skill.skillId,
      name: skill.name,
      targetLevel: skill.targetLevel,
      status: 'MEASURED',
      estimatedLevel: level,
      knowledge: percent(k),
      application: percent(a),
      confidence,
      answered: answered.length,
    };
  });
}

/**
 * المستوى المقترح: أول مستوى فيه مهارة غير مقاسة أو دون المستهدف. إن استوفى
 * الطالب كل المستويات فآخرها (يعمّق فيه) — لا «لا شيء يُتعلّم».
 */
export function recommendLevel(
  skills: SkillResult[],
  track: TrackContext,
): { key: string; title: string } | null {
  if (track.levels.length === 0) return null;
  const byId = new Map(skills.map((s) => [s.skillId, s]));
  for (const level of track.levels) {
    const inLevel = track.skills.filter((s) => s.levelKey === level.key);
    const hasGap = inLevel.some((s) => {
      const result = byId.get(s.skillId);
      return !result || result.status === 'UNMEASURED' || (result.estimatedLevel ?? 0) < s.targetLevel;
    });
    if (hasGap) return level;
  }
  return track.levels[track.levels.length - 1]!;
}

function overallConfidence(skills: SkillResult[]): GuidanceSkillConfidence {
  const measured = skills.filter((s) => s.status === 'MEASURED');
  if (measured.length === 0 || measured.length * 2 < skills.length) return 'LOW';
  const rank = { LOW: 0, MEDIUM: 1, HIGH: 2 } as const;
  const avg = mean(measured.map((s) => rank[s.confidence!]));
  return avg >= 1.5 ? 'HIGH' : avg >= 0.75 ? 'MEDIUM' : 'LOW';
}

export function buildBrief(
  skills: SkillResult[],
  track: TrackContext,
  weeklyHours: number,
): { recommendedLevel: { key: string; title: string } | null; brief: GuidanceBrief } {
  const recommendedLevel = recommendLevel(skills, track);
  const levelIndex = new Map(track.levels.map((l, i) => [l.key, i]));
  const from = recommendedLevel ? (levelIndex.get(recommendedLevel.key) ?? 0) : 0;

  // الساعات من المستوى المقترح فصاعداً — ما سبقه أثبته الطالب.
  const remaining = track.milestones.filter(
    (m) => m.isRequired && (m.levelKey === null || (levelIndex.get(m.levelKey) ?? 0) >= from),
  );
  const hours = remaining.reduce((sum, m) => sum + m.estimatedHours, 0);

  const sample = (
    recommendedLevel
      ? track.milestones.filter((m) => m.levelKey === recommendedLevel.key)
      : track.milestones
  )
    .slice(0, 3)
    .map((m) => m.expectedOutput);

  const measured = skills.filter((s) => s.status === 'MEASURED');
  return {
    recommendedLevel,
    brief: {
      track: { slug: track.trackSlug, title: track.trackTitle, version: track.version },
      recommendedLevel,
      overallConfidence: overallConfidence(skills),
      measuredCount: measured.length,
      totalSkills: skills.length,
      strengths: measured.filter((s) => s.estimatedLevel! >= s.targetLevel).map((s) => s.name),
      gaps: measured
        .filter((s) => s.estimatedLevel! < s.targetLevel)
        .map((s) => ({ name: s.name, estimatedLevel: s.estimatedLevel!, targetLevel: s.targetLevel })),
      unmeasured: skills.filter((s) => s.status === 'UNMEASURED').map((s) => s.name),
      duration: {
        hours,
        weeklyHours,
        // نطاق لا رقم: السرعة تختلف، والوعد بمدة ثابتة غير قابل للقياس.
        minWeeks: Math.max(1, Math.ceil((hours * 0.8) / weeklyHours)),
        maxWeeks: Math.max(1, Math.ceil((hours * 1.3) / weeklyHours)),
      },
      sampleOutputs: sample,
      requirements: track.requirements,
    },
  };
}

/**
 * ترتيب المسارات من أسئلة الاستكشاف: مجموع أوزان الخيارات المختارة لكل مسار
 * منشور. توصية قابلة للنقاش لا حكم (§05). بلا أي وزن ⇒ قائمة فارغة، والطالب يختار.
 */
export function rankTracks(
  questions: QuestionSnapshot[],
  answers: ReadonlyMap<string, string>,
  publishedSlugs: string[],
): { slug: string; score: number }[] {
  const scores = new Map(publishedSlugs.map((slug) => [slug, 0]));
  for (const question of questions) {
    if (question.stage !== 'EXPLORATION') continue;
    const option = (question.options as ExplorationOption[]).find((o) => o.key === answers.get(question.id));
    for (const [slug, weight] of Object.entries(option?.trackWeights ?? {})) {
      if (scores.has(slug)) scores.set(slug, scores.get(slug)! + weight);
    }
  }
  return [...scores.entries()]
    .map(([slug, score]) => ({ slug, score }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || publishedSlugs.indexOf(a.slug) - publishedSlugs.indexOf(b.slug));
}
