import { describe, expect, it } from 'vitest';
import { GUIDANCE_CONTENT_STATUSES, GUIDANCE_VERSION_ACTIONS } from '@etra/validators';
import { isVersionEditable, isVersionOpen, transitionVersion } from './track-version-status';

describe('دورة حياة إصدار المسار', () => {
  it.each([
    ['DRAFT', 'SUBMIT', 'IN_REVIEW'],
    ['CHANGES_REQUESTED', 'SUBMIT', 'IN_REVIEW'],
    ['IN_REVIEW', 'APPROVE', 'APPROVED'],
    ['APPROVED', 'PUBLISH', 'PUBLISHED'],
  ] as const)('%s —%s→ %s', (from, action, to) => {
    expect(transitionVersion(from, action)).toEqual({ ok: true, to });
  });

  it('طلب التعديل والإيقاف يشترطان سبباً', () => {
    expect(transitionVersion('IN_REVIEW', 'REQUEST_CHANGES')).toEqual({ ok: false, error: 'REASON_REQUIRED' });
    expect(transitionVersion('IN_REVIEW', 'REQUEST_CHANGES', '  ')).toEqual({ ok: false, error: 'REASON_REQUIRED' });
    expect(transitionVersion('IN_REVIEW', 'REQUEST_CHANGES', 'الأوزان ناقصة')).toEqual({ ok: true, to: 'CHANGES_REQUESTED' });
    expect(transitionVersion('PUBLISHED', 'DEPRECATE', 'استُبدل')).toEqual({ ok: true, to: 'DEPRECATED' });
  });

  it('لا نشر بلا اعتماد، ولا عودة من المنشور إلى التحرير', () => {
    expect(transitionVersion('DRAFT', 'PUBLISH')).toEqual({ ok: false, error: 'INVALID_TRANSITION' });
    expect(transitionVersion('IN_REVIEW', 'PUBLISH')).toEqual({ ok: false, error: 'INVALID_TRANSITION' });
    expect(transitionVersion('PUBLISHED', 'SUBMIT')).toEqual({ ok: false, error: 'INVALID_TRANSITION' });
    expect(transitionVersion('DEPRECATED', 'PUBLISH')).toEqual({ ok: false, error: 'INVALID_TRANSITION' });
  });

  it('المصفوفة كاملة: كل انتقال غير مُعلن مرفوض', () => {
    const allowed = new Set([
      'DRAFT:SUBMIT', 'CHANGES_REQUESTED:SUBMIT', 'IN_REVIEW:REQUEST_CHANGES',
      'IN_REVIEW:APPROVE', 'APPROVED:PUBLISH', 'PUBLISHED:DEPRECATE',
    ]);
    for (const from of GUIDANCE_CONTENT_STATUSES) {
      for (const action of GUIDANCE_VERSION_ACTIONS) {
        const result = transitionVersion(from, action, 'سبب');
        expect(result.ok, `${from}:${action}`).toBe(allowed.has(`${from}:${action}`));
      }
    }
  });

  it('التحرير في DRAFT وCHANGES_REQUESTED فقط', () => {
    expect(GUIDANCE_CONTENT_STATUSES.filter(isVersionEditable)).toEqual(['DRAFT', 'CHANGES_REQUESTED']);
  });

  it('المفتوح: كل ما عدا المنشور والمنتهي', () => {
    expect(GUIDANCE_CONTENT_STATUSES.filter(isVersionOpen)).toEqual([
      'DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED',
    ]);
  });
});
