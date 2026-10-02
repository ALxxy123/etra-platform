import type { BankQuestion, QuestionSnapshot, TrackContext } from './assessment-types';

export const S = {
  http: '00000000-0000-4000-8000-0000000000a1',
  api: '00000000-0000-4000-8000-0000000000a2',
  db: '00000000-0000-4000-8000-0000000000a3',
} as const;

let seq = 0;
const qid = () => `00000000-0000-4000-9000-${String(++seq).padStart(12, '0')}`;

export function knowledge(skillId: string, difficulty: number, group: string): BankQuestion {
  return {
    id: qid(),
    kind: 'KNOWLEDGE',
    skillId,
    difficulty,
    variantGroup: group,
    prompt: `سؤال معرفة ${group}`,
    options: [
      { key: 'a', text: 'صحيح', correct: true },
      { key: 'b', text: 'خطأ', correct: false },
    ],
  };
}

export function scenario(skillId: string, difficulty: number, group: string): BankQuestion {
  return {
    id: qid(),
    kind: 'SCENARIO',
    skillId,
    difficulty,
    variantGroup: group,
    prompt: `سيناريو ${group}`,
    options: [
      { key: 'best', text: 'الأفضل', score: 1 },
      { key: 'ok', text: 'مقبول', score: 0.5 },
      { key: 'bad', text: 'سيئ', score: 0 },
    ],
  };
}

export function exploration(group: string, weights: Record<string, Record<string, number>>): BankQuestion {
  return {
    id: qid(),
    kind: 'EXPLORATION',
    skillId: null,
    difficulty: null,
    variantGroup: group,
    prompt: `استكشاف ${group}`,
    options: Object.entries(weights).map(([key, trackWeights]) => ({ key, text: key, trackWeights })),
  };
}

export const snap = (q: BankQuestion, stage: 'EXPLORATION' | 'SKILLS' = 'SKILLS'): QuestionSnapshot => ({
  ...q,
  stage,
});

export function trackContext(override: Partial<TrackContext> = {}): TrackContext {
  return {
    trackId: 't1',
    trackSlug: 'backend',
    trackTitle: 'تطوير Backend',
    versionId: 'v1',
    version: 1,
    requirements: ['حاسوب بذاكرة ٨GB'],
    levels: [
      { key: 'L1', title: 'الأساسيات' },
      { key: 'L2', title: 'الإنتاج' },
    ],
    skills: [
      { skillId: S.http, name: 'HTTP', targetLevel: 3, levelKey: 'L1' },
      { skillId: S.api, name: 'تصميم API', targetLevel: 3, levelKey: 'L1' },
      { skillId: S.db, name: 'قواعد البيانات', targetLevel: 3, levelKey: 'L2' },
    ],
    milestones: [
      { title: 'م١', expectedOutput: 'خدمة REST', estimatedHours: 10, levelKey: 'L1', isRequired: true },
      { title: 'م٢', expectedOutput: 'API حجز', estimatedHours: 10, levelKey: 'L1', isRequired: true },
      { title: 'م٣', expectedOutput: 'قاعدة بيانات', estimatedHours: 20, levelKey: 'L2', isRequired: true },
      { title: 'م٤', expectedOutput: 'حاوية', estimatedHours: 8, levelKey: 'L2', isRequired: false },
    ],
    ...override,
  };
}
