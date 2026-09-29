import { describe, expect, it } from 'vitest';
import { S, exploration, knowledge, scenario, snap, trackContext } from './assessment.fixtures';
import { buildBrief, rankTracks, recommendLevel, scoreSkills } from './assessment-scoring';

describe('تصحيح المهارات (v1)', () => {
  it('مهارة بلا إجابة ⇒ «غير مقاس» لا صفر (§06)', () => {
    const [http] = scoreSkills([], new Map(), trackContext());
    expect(http).toMatchObject({ status: 'UNMEASURED', estimatedLevel: null, knowledge: null, confidence: null });
  });

  it('المعرفة والتطبيق يُحسبان منفصلين، والتطبيق أثقل', () => {
    const k = snap(knowledge(S.http, 3, 'k'));
    const s = snap(scenario(S.http, 3, 's'));
    const answers = new Map([[k.id, 'a'], [s.id, 'ok']]);
    const [http] = scoreSkills([k, s], answers, trackContext());
    // 0.4×1 + 0.6×0.5 = 0.7 ⇒ round(0.7×3) = 2
    expect(http).toMatchObject({ status: 'MEASURED', knowledge: 100, application: 50, estimatedLevel: 2, answered: 2 });
  });

  it('الاختيار المتعدد وحده لا يرفع فوق المستوى ٢ مهما صحّت الإجابات (§15)', () => {
    const qs = [snap(knowledge(S.http, 5, 'a')), snap(knowledge(S.http, 5, 'b')), snap(knowledge(S.http, 5, 'c'))];
    const [http] = scoreSkills(qs, new Map(qs.map((q) => [q.id, 'a'])), trackContext());
    expect(http!.estimatedLevel).toBe(2);
    expect(http!.application).toBeNull();
  });

  it('لا يُدّعى مستوى أعلى من أصعب سؤال سُئل عنه', () => {
    const qs = [snap(knowledge(S.http, 2, 'a')), snap(scenario(S.http, 2, 'b'))];
    const [http] = scoreSkills(qs, new Map([[qs[0]!.id, 'a'], [qs[1]!.id, 'best']]), trackContext());
    expect(http!.estimatedLevel).toBe(2);
  });

  it('الإجابة الخاطئة كلها ⇒ المستوى ١ (أدنى مقاس) لا صفر', () => {
    const qs = [snap(knowledge(S.http, 3, 'a')), snap(scenario(S.http, 3, 'b'))];
    const [http] = scoreSkills(qs, new Map([[qs[0]!.id, 'b'], [qs[1]!.id, 'bad']]), trackContext());
    expect(http!.estimatedLevel).toBe(1);
  });

  it('الثقة: عالية بثلاث إجابات من النوعين، ومنخفضة بإجابة واحدة', () => {
    const qs = [snap(knowledge(S.http, 1, 'a')), snap(knowledge(S.http, 2, 'b')), snap(scenario(S.http, 3, 'c'))];
    const all = scoreSkills(qs, new Map(qs.map((q) => [q.id, q.kind === 'SCENARIO' ? 'best' : 'a'])), trackContext());
    expect(all[0]!.confidence).toBe('HIGH');
    const one = scoreSkills([qs[0]!], new Map([[qs[0]!.id, 'a']]), trackContext());
    expect(one[0]!.confidence).toBe('LOW');
  });

  it('سؤال مُقدَّم بلا إجابة لا يُحتسب', () => {
    const qs = [snap(knowledge(S.http, 1, 'a')), snap(knowledge(S.http, 1, 'b'))];
    const [http] = scoreSkills(qs, new Map([[qs[0]!.id, 'a']]), trackContext());
    expect(http!.answered).toBe(1);
  });
});

describe('المستوى المقترح', () => {
  const measured = (skillId: string, level: number) => ({
    skillId, name: '', targetLevel: 3, status: 'MEASURED' as const, estimatedLevel: level,
    knowledge: 100, application: 100, confidence: 'HIGH' as const, answered: 3,
  });

  it('أول مستوى فيه فجوة', () => {
    expect(recommendLevel([measured(S.http, 3), measured(S.api, 1), measured(S.db, 1)], trackContext())?.key).toBe('L1');
    expect(recommendLevel([measured(S.http, 3), measured(S.api, 3), measured(S.db, 1)], trackContext())?.key).toBe('L2');
  });

  it('غير المقاس فجوة — لا يُفترض الإتقان', () => {
    expect(recommendLevel([measured(S.http, 3), measured(S.db, 5)], trackContext())?.key).toBe('L1');
  });

  it('استوفى كل شيء ⇒ آخر مستوى لا «لا شيء»', () => {
    expect(recommendLevel([measured(S.http, 4), measured(S.api, 4), measured(S.db, 4)], trackContext())?.key).toBe('L2');
  });
});

describe('التقرير المجاني', () => {
  it('المدة نطاق من المستوى المقترح فصاعداً وبالمراحل الإلزامية فقط', () => {
    const { brief } = buildBrief(
      [
        { skillId: S.http, name: 'HTTP', targetLevel: 3, status: 'MEASURED', estimatedLevel: 4, knowledge: 100, application: 100, confidence: 'HIGH', answered: 3 },
        { skillId: S.api, name: 'تصميم API', targetLevel: 3, status: 'MEASURED', estimatedLevel: 3, knowledge: 100, application: 100, confidence: 'HIGH', answered: 3 },
        { skillId: S.db, name: 'قواعد البيانات', targetLevel: 3, status: 'MEASURED', estimatedLevel: 1, knowledge: 0, application: 0, confidence: 'MEDIUM', answered: 2 },
      ],
      trackContext(),
      5,
    );
    expect(brief.recommendedLevel?.key).toBe('L2');
    // L2 الإلزامية: ٢٠ ساعة (الحاوية اختيارية) ⇒ ٤ ساعات أسبوعياً… ٥ ⇒ ٤–٦ أسابيع
    expect(brief.duration).toEqual({ hours: 20, weeklyHours: 5, minWeeks: 4, maxWeeks: 6 });
    expect(brief.strengths).toEqual(['HTTP', 'تصميم API']);
    expect(brief.gaps).toEqual([{ name: 'قواعد البيانات', estimatedLevel: 1, targetLevel: 3 }]);
    expect(brief.sampleOutputs).toEqual(['قاعدة بيانات', 'حاوية']);
    expect(brief.requirements).toEqual(['حاسوب بذاكرة ٨GB']);
  });

  it('غير المقاس يظهر قائمةً مستقلة، والثقة العامة منخفضة إن غلب', () => {
    const { brief } = buildBrief(scoreSkills([], new Map(), trackContext()), trackContext(), 10);
    expect(brief.unmeasured).toEqual(['HTTP', 'تصميم API', 'قواعد البيانات']);
    expect(brief.measuredCount).toBe(0);
    expect(brief.overallConfidence).toBe('LOW');
    expect(brief.gaps).toEqual([]);
  });
});

describe('ترتيب المسارات من الاستكشاف', () => {
  it('مجموع الأوزان للمسارات المنشورة فقط، تنازلياً', () => {
    const q1 = snap(exploration('a', { x: { backend: 2, data: 1 } }), 'EXPLORATION');
    const q2 = snap(exploration('b', { y: { data: 3, archived: 5 } }), 'EXPLORATION');
    const ranked = rankTracks([q1, q2], new Map([[q1.id, 'x'], [q2.id, 'y']]), ['backend', 'data']);
    expect(ranked).toEqual([{ slug: 'data', score: 4 }, { slug: 'backend', score: 2 }]);
  });

  it('بلا ترجيح ⇒ قائمة فارغة (الطالب يختار بنفسه)', () => {
    expect(rankTracks([], new Map(), ['backend'])).toEqual([]);
  });
});
