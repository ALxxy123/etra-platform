import { describe, expect, it } from 'vitest';
import type { GuidanceMilestoneStatus } from '@etra/validators';
import { canReview, canStart, evidenceLevel, passAllowed, skillLevel, submitBlock, unlockChanges } from './progress-rules';

const rows = (...statuses: GuidanceMilestoneStatus[]) => statuses.map((status, i) => ({ id: `p${i + 1}`, status }));

describe('unlockChanges', () => {
  it('خطة جديدة: الأولى تُفتح والباقي مقفل', () => {
    expect(unlockChanges(rows('LOCKED', 'LOCKED', 'LOCKED'))).toEqual([{ id: 'p1', from: 'LOCKED', to: 'AVAILABLE' }]);
  });

  it('بعد الاجتياز تُفتح التالية وحدها', () => {
    expect(unlockChanges(rows('PASSED', 'LOCKED', 'LOCKED'))).toEqual([{ id: 'p2', from: 'LOCKED', to: 'AVAILABLE' }]);
  });

  it('ما بدأه الطالب لا يُمسّ، ومتاحة لم تبدأ وصارت بعد غيرها تُقفل', () => {
    expect(unlockChanges(rows('IN_PROGRESS', 'AVAILABLE', 'CHANGES_REQUESTED'))).toEqual([
      { id: 'p2', from: 'AVAILABLE', to: 'LOCKED' },
    ]);
    expect(unlockChanges(rows('PASSED', 'PASSED'))).toEqual([]);
  });
});

describe('الانتقالات', () => {
  it('البدء من «متاحة» وحدها', () => {
    expect(canStart('AVAILABLE')).toBe(true);
    expect(canStart('LOCKED')).toBe(false);
  });

  it.each([
    ['IN_PROGRESS', 0, 3, null],
    ['CHANGES_REQUESTED', 2, 3, null],
    ['CHANGES_REQUESTED', 3, 3, 'NO_ATTEMPTS'],
    ['AVAILABLE', 0, 3, 'NOT_OPEN'],
    ['LOCKED', 0, 3, 'NOT_OPEN'],
    ['SUBMITTED', 1, 3, 'PENDING_REVIEW'],
    ['UNDER_REVIEW', 1, 3, 'PENDING_REVIEW'],
    ['PASSED', 1, 3, 'PASSED'],
  ] as const)('التسليم في %s (%d/%d) ⇒ %s', (status, used, allowed, block) => {
    expect(submitBlock(status, used, allowed)).toBe(block);
  });

  it('المراجعة للمسلَّمة وقيد المراجعة', () => {
    expect(canReview('SUBMITTED')).toBe(true);
    expect(canReview('UNDER_REVIEW')).toBe(true);
    expect(canReview('IN_PROGRESS')).toBe(false);
  });
});

describe('passAllowed — AC-07', () => {
  it('حرج غير مستوفى أو درجة دون الحدّ ⇒ لا اجتياز', () => {
    expect(passAllowed({ scorePercent: 90, criticalMet: false }, 70)).toMatchObject({ ok: false });
    expect(passAllowed({ scorePercent: 60, criticalMet: true }, 70)).toMatchObject({ ok: false });
    expect(passAllowed({ scorePercent: 70, criticalMet: true }, 70)).toEqual({ ok: true });
  });

  it('بلا Rubric يقرّر المرشد', () => {
    expect(passAllowed({ scorePercent: null, criticalMet: null }, null)).toEqual({ ok: true });
  });
});

describe('الأدلة ومستوى المهارة', () => {
  it('الاجتياز ٣، و٩٠٪ فأعلى ٤، ولا يتجاوز المستهدف', () => {
    expect(evidenceLevel(75, 4)).toBe(3);
    expect(evidenceLevel(95, 4)).toBe(4);
    expect(evidenceLevel(95, 3)).toBe(3);
    expect(evidenceLevel(null, 2)).toBe(2);
  });

  it('بلا دليل ⇒ غير مقاس، ومعه أعلى دليل', () => {
    expect(skillLevel([])).toBeNull();
    expect(skillLevel([3, 4, 3])).toBe(4);
  });
});
