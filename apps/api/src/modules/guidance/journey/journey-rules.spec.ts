import { describe, expect, it } from 'vitest';
import {
  defaultPlanItems,
  enrollmentEndsAt,
  planItemIssues,
  planLoad,
  scoreRubric,
  type TemplateMilestone,
} from './journey-rules';

const criteria = [
  { id: 'c1', title: 'الصحة', weight: 60, isCritical: true },
  { id: 'c2', title: 'الوضوح', weight: 40, isCritical: false },
];

describe('scoreRubric', () => {
  it('مرجّح بالأوزان، والحرج من «مقبول»', () => {
    const r = scoreRubric(criteria, [
      { criterionId: 'c1', level: 4 },
      { criterionId: 'c2', level: 2 },
    ]);
    expect(r).toMatchObject({ ok: true, scorePercent: 80, criticalMet: true });
  });

  it('معيار حرج دون «مقبول» ⇒ غير مستوفى مهما علت الدرجة', () => {
    const r = scoreRubric(criteria, [
      { criterionId: 'c1', level: 1 },
      { criterionId: 'c2', level: 4 },
    ]);
    expect(r).toMatchObject({ ok: true, scorePercent: 55, criticalMet: false });
  });

  it.each([
    [[{ criterionId: 'c1', level: 2 }], 'قيّم كل معايير'],
    [[{ criterionId: 'c1', level: 2 }, { criterionId: 'c1', level: 3 }], 'مكرّر'],
    [[{ criterionId: 'x', level: 2 }, { criterionId: 'c2', level: 2 }], 'لا يخصّ'],
  ])('%o ⇒ مرفوض', (scores, error) => {
    const r = scoreRubric(criteria, scores);
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.error).toContain(error);
  });

  it('بلا Rubric ⇒ بلا درجة لا صفر', () => {
    expect(scoreRubric([], [])).toEqual({ ok: true, rows: [], scorePercent: null, criticalMet: null });
  });
});

const ms = (id: string, position: number, levelPosition: number | null, isRequired = true): TemplateMilestone => ({
  id,
  position,
  levelPosition,
  isRequired,
  title: `مرحلة ${id}`,
  estimatedHours: 10,
});
const template = [ms('m3', 3, 2), ms('m1', 1, 1), ms('m2', 2, 1, false), ms('free', 4, null)];

describe('defaultPlanItems', () => {
  it('من مستوى البداية فما بعده، بترتيب المسار', () => {
    expect(defaultPlanItems(template, 1).map((m) => m.id)).toEqual(['m1', 'm2', 'm3', 'free']);
    expect(defaultPlanItems(template, 2).map((m) => m.id)).toEqual(['m3', 'free']);
  });
});

describe('planItemIssues', () => {
  it('حذف إلزامية في النطاق مرفوض، والاختيارية تُحذف، وما قبل البداية خارج النطاق', () => {
    expect(planItemIssues(['m1', 'm3', 'free'], template, 1)).toEqual([]);
    expect(planItemIssues(['m3'], template, 2).join(' ')).toContain('«مرحلة free» إلزامية');
    expect(planItemIssues(['m1', 'free'], template, 1).join(' ')).toContain('«مرحلة m3» إلزامية');
  });

  it('مرحلة غريبة أو مكرّرة', () => {
    expect(planItemIssues(['m1', 'm3', 'free', 'alien'], template, 1)).toContain('مرحلة لا تخصّ إصدار مسار الطالب');
    expect(planItemIssues(['m1', 'm1', 'm3', 'free'], template, 1)).toContain('مرحلة مكرّرة في الخطة');
  });
});

describe('planLoad و enrollmentEndsAt', () => {
  it('الحمل مقابل المدة', () => {
    expect(planLoad(40, 8, 4)).toEqual({ totalHours: 40, weeksNeeded: 5, fits: false });
    expect(planLoad(30, 8, 4)).toEqual({ totalHours: 30, weeksNeeded: 4, fits: true });
    expect(planLoad(30, null, 4)).toEqual({ totalHours: 30, weeksNeeded: null, fits: null });
  });

  it('النهاية بعد مدة الباقة من الاعتماد', () => {
    expect(enrollmentEndsAt(new Date('2026-10-04T00:00:00Z'), 4).toISOString()).toBe('2026-11-01T00:00:00.000Z');
  });
});
