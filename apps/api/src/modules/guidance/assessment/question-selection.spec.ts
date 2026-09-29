import { describe, expect, it } from 'vitest';
import { S, exploration, knowledge, scenario, trackContext } from './assessment.fixtures';
import {
  MAX_GROUPS_PER_SKILL,
  selectExplorationQuestions,
  selectSkillQuestions,
  toPublicQuestion,
} from './question-selection';

const first = () => 0;

describe('اختيار أسئلة المهارات', () => {
  it('نسخة واحدة من كل مجموعة تكافؤ، مرتّبة بالصعوبة', () => {
    const a1 = knowledge(S.http, 2, 'http-status');
    const a2 = knowledge(S.http, 2, 'http-status');
    const b = knowledge(S.http, 1, 'http-verbs');
    const picked = selectSkillQuestions([a1, a2, b], trackContext().skills, [], first);
    expect(picked.map((q) => q.variantGroup)).toEqual(['http-verbs', 'http-status']);
    expect(picked.every((q) => q.stage === 'SKILLS')).toBe(true);
  });

  it('الإعادة تختار نسخة لم يرها الطالب (§15: نسخ متكافئة)', () => {
    const v1 = knowledge(S.http, 1, 'g');
    const v2 = knowledge(S.http, 1, 'g');
    expect(selectSkillQuestions([v1, v2], trackContext().skills, [v1.id], first)[0]!.id).toBe(v2.id);
    expect(selectSkillQuestions([v1, v2], trackContext().skills, [v2.id], first)[0]!.id).toBe(v1.id);
  });

  it('حين رأى كل النسخ يعيد استعمال إحداها بدل إسقاط المهارة', () => {
    const v1 = knowledge(S.http, 1, 'g');
    expect(selectSkillQuestions([v1], trackContext().skills, [v1.id], first)).toHaveLength(1);
  });

  it('ثلاث مجموعات على الأكثر لكل مهارة، والسيناريو مضمون حين يوجد', () => {
    const bank = [
      knowledge(S.api, 1, 'k1'),
      knowledge(S.api, 2, 'k2'),
      knowledge(S.api, 3, 'k3'),
      knowledge(S.api, 4, 'k4'),
      scenario(S.api, 5, 's5'),
    ];
    const picked = selectSkillQuestions(bank, trackContext().skills, [], first);
    expect(picked).toHaveLength(MAX_GROUPS_PER_SKILL);
    expect(picked.some((q) => q.kind === 'SCENARIO')).toBe(true);
  });

  it('لا يأخذ أسئلة مهارات خارج المسار ولا أسئلة الاستكشاف', () => {
    const outside = knowledge('00000000-0000-4000-8000-0000000000ff', 1, 'x');
    const explore = exploration('e', { a: { backend: 1 } });
    expect(selectSkillQuestions([outside, explore], trackContext().skills, [], first)).toEqual([]);
  });
});

describe('أسئلة الاستكشاف', () => {
  it('نسخة لكل مجموعة، بمرحلة EXPLORATION', () => {
    const picked = selectExplorationQuestions(
      [exploration('interest', { a: { backend: 2 } }), exploration('interest', { a: { data: 2 } }), exploration('work', { a: { data: 1 } })],
      [],
      first,
    );
    expect(picked).toHaveLength(2);
    expect(picked.every((q) => q.stage === 'EXPLORATION')).toBe(true);
  });
});

describe('السؤال كما يراه الطالب', () => {
  it('لا يحمل الإجابة الصحيحة ولا الدرجات ولا الأوزان', () => {
    const names = new Map([[S.http, 'HTTP']]);
    for (const q of [knowledge(S.http, 1, 'g'), scenario(S.http, 2, 's'), exploration('e', { a: { backend: 3 } })]) {
      const pub = toPublicQuestion({ ...q, stage: 'SKILLS' }, names);
      const raw = JSON.stringify(pub);
      expect(raw).not.toMatch(/correct|score|trackWeights|difficulty|variantGroup/);
      expect(pub.options.every((o) => Object.keys(o).sort().join() === 'key,text')).toBe(true);
    }
  });
});
