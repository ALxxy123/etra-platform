import { describe, expect, it } from 'vitest';
import {
  buildSubmitBlock,
  canEditBrief,
  canReviewStage,
  designSubmitBlock,
  projectGates,
  statusAfterReview,
  usesCycle,
} from './project-rules';

describe('projectGates', () => {
  it('`project.defense` يفعّل بوابتَي التصميم والدفاع معاً', () => {
    expect(projectGates([{ key: 'project.defense', value: 1 }])).toEqual({ requiresDesign: true, requiresDefense: true });
    expect(projectGates([{ key: 'project.resubmission_cycles', value: 2 }])).toEqual({ requiresDesign: false, requiresDefense: false });
  });

  it('لقطة تالفة ⇒ بلا بوابات، لا خطأ', () => {
    expect(projectGates('x')).toEqual({ requiresDesign: false, requiresDefense: false });
  });
});

describe('التسليم', () => {
  it('الوصف يُعدَّل قبل أول تسليم وحده', () => {
    expect(canEditBrief('ASSIGNED', 0)).toBe(true);
    expect(canEditBrief('ASSIGNED', 1)).toBe(false);
    expect(canEditBrief('BUILDING', 0)).toBe(false);
  });

  it('التصميم: لمشروع ببوابة، بعد الإسناد أو طلب تعديله', () => {
    expect(designSubmitBlock({ status: 'ASSIGNED', requiresDesign: true })).toBeNull();
    expect(designSubmitBlock({ status: 'DESIGN_CHANGES', requiresDesign: true })).toBeNull();
    expect(designSubmitBlock({ status: 'DESIGN_REVIEW', requiresDesign: true })).toBe('PENDING_REVIEW');
    expect(designSubmitBlock({ status: 'BUILDING', requiresDesign: true })).toBe('NOT_OPEN');
    expect(designSubmitBlock({ status: 'ASSIGNED', requiresDesign: false })).toBe('NOT_OPEN');
  });

  it.each([
    ['ASSIGNED', false, null],
    ['ASSIGNED', true, 'NOT_OPEN'],
    ['DESIGN_REVIEW', true, 'NOT_OPEN'],
    ['BUILDING', true, null],
    ['CHANGES_REQUESTED', false, null],
    ['REVIEW', false, 'PENDING_REVIEW'],
    ['DEFENSE', true, 'PASSED'],
    ['PASSED', false, 'PASSED'],
  ] as const)('التنفيذ في %s (بوابة تصميم: %s) ⇒ %s', (status, requiresDesign, block) => {
    expect(buildSubmitBlock({ status, requiresDesign })).toBe(block);
  });

  it('التسليم الأول بلا مقابل، وما بعده يستهلك دورة', () => {
    expect(usesCycle(1)).toBe(false);
    expect(usesCycle(2)).toBe(true);
  });
});

describe('المراجعة', () => {
  it('كل مرحلة تُراجَع في حالتها وحدها', () => {
    expect(canReviewStage('DESIGN', 'DESIGN_REVIEW')).toBe(true);
    expect(canReviewStage('DESIGN', 'REVIEW')).toBe(false);
    expect(canReviewStage('BUILD', 'REVIEW')).toBe(true);
    expect(canReviewStage('BUILD', 'DESIGN_REVIEW')).toBe(false);
  });

  it('اعتماد التصميم يفتح التنفيذ، وقبول التنفيذ يذهب للدفاع إن شملته الباقة', () => {
    expect(statusAfterReview('DESIGN', 'PASSED', true)).toBe('BUILDING');
    expect(statusAfterReview('DESIGN', 'CHANGES_REQUESTED', true)).toBe('DESIGN_CHANGES');
    expect(statusAfterReview('BUILD', 'CHANGES_REQUESTED', true)).toBe('CHANGES_REQUESTED');
    expect(statusAfterReview('BUILD', 'PASSED', true)).toBe('DEFENSE');
    expect(statusAfterReview('BUILD', 'PASSED', false)).toBe('PASSED');
  });
});
