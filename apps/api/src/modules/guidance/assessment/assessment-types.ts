import type {
  GuidanceQuestionKind,
  GuidanceSkillConfidence,
} from '@etra/validators';

/** إصدار قواعد التصحيح — يُحفظ في كل محاولة ونتيجة؛ تغيير القواعد يرفعه. */
export const ASSESSMENT_RULES_VERSION = 'v1';

export type KnowledgeOption = { key: string; text: string; correct: boolean };
export type ScenarioOption = { key: string; text: string; score: number };
export type ExplorationOption = { key: string; text: string; trackWeights: Record<string, number> };
export type QuestionOption = KnowledgeOption | ScenarioOption | ExplorationOption;

/** سؤال في البنك كما يُقرأ من القاعدة. */
export interface BankQuestion {
  id: string;
  kind: GuidanceQuestionKind;
  skillId: string | null;
  difficulty: number | null;
  variantGroup: string;
  prompt: string;
  options: QuestionOption[];
}

/** لقطة السؤال داخل المحاولة — كاملة بما يحكم الصحة، ولا تغادر الخادم هكذا. */
export interface QuestionSnapshot extends BankQuestion {
  stage: 'EXPLORATION' | 'SKILLS';
}

/** ما يراه الطالب من السؤال: النص والخيارات بلا صحة ولا درجات ولا أوزان. */
export interface PublicQuestion {
  id: string;
  kind: GuidanceQuestionKind;
  stage: 'EXPLORATION' | 'SKILLS';
  prompt: string;
  skillName: string | null;
  options: { key: string; text: string }[];
}

export interface TrackSkillContext {
  skillId: string;
  name: string;
  targetLevel: number;
  levelKey: string | null;
}

export interface TrackContext {
  trackId: string;
  trackSlug: string;
  trackTitle: string;
  versionId: string;
  version: number;
  requirements: string[];
  levels: { key: string; title: string }[];
  skills: TrackSkillContext[];
  milestones: {
    title: string;
    expectedOutput: string;
    estimatedHours: number;
    levelKey: string | null;
    isRequired: boolean;
  }[];
}

export interface SkillResult {
  skillId: string;
  name: string;
  targetLevel: number;
  status: 'MEASURED' | 'UNMEASURED';
  /** ١–٥، أو null لغير المقاس. */
  estimatedLevel: number | null;
  /** نسبة مئوية ٠–١٠٠، أو null حين لم يُسأل عنها. */
  knowledge: number | null;
  application: number | null;
  confidence: GuidanceSkillConfidence | null;
  answered: number;
}

export interface GuidanceBrief {
  track: { slug: string; title: string; version: number };
  recommendedLevel: { key: string; title: string } | null;
  overallConfidence: GuidanceSkillConfidence;
  measuredCount: number;
  totalSkills: number;
  strengths: string[];
  gaps: { name: string; estimatedLevel: number; targetLevel: number }[];
  unmeasured: string[];
  duration: { hours: number; weeklyHours: number; minWeeks: number; maxWeeks: number };
  sampleOutputs: string[];
  requirements: string[];
}
