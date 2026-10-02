import { describe, expect, it } from 'vitest';
import type { GuidancePackageVersionContent } from '@etra/validators';
import {
  counterGrants,
  displayEntitlements,
  publishIssues,
  seatState,
  settlementAction,
} from './package-rules';

const base: GuidancePackageVersionContent = {
  price: 349,
  durationWeeks: 4,
  summary: 'تقدم مركّز على فجوة محددة',
  outcome: 'Mini Project أو Artifact',
  entitlements: [
    { key: 'mentor.sessions.total', value: 2 },
    { key: 'mentor.session_minutes', value: 30 },
    { key: 'project.resubmission_cycles', value: 1 },
  ],
};

describe('publishIssues — حارس AC-16', () => {
  it('باقة بمفاتيح مفعّلة تُنشر', () => {
    expect(publishIssues(base)).toEqual([]);
  });

  it.each([
    'labs.credit_limit',
    'career.mock_interview',
    'mentor.direct_messaging',
  ] as const)('%s غير مفعّل ⇒ لا نشر', (key) => {
    const issues = publishIssues({ ...base, entitlements: [...base.entitlements, { key, value: 1 }] });
    expect(issues.join(' ')).toMatch(/غير مفعّلة/);
  });

  it('لا باقة بلا جلسة إرشاد', () => {
    const issues = publishIssues({
      ...base,
      entitlements: base.entitlements.filter((e) => e.key !== 'mentor.sessions.total'),
    });
    expect(issues).toContain('الباقة بلا جلسة إرشاد واحدة على الأقل');
  });
});

describe('displayEntitlements', () => {
  it('يُسقط غير المفعّل والصفري حتى لو وصل من القاعدة', () => {
    const shown = displayEntitlements([
      { key: 'mentor.sessions.total', value: 4 },
      { key: 'labs.credit_limit', value: 600 },
      { key: 'project.defense', value: 0 },
    ]);
    expect(shown.map((e) => e.key)).toEqual(['mentor.sessions.total']);
    expect(shown[0]).toMatchObject({ label: 'جلسات إرشاد مباشرة', unit: 'جلسة', kind: 'counter' });
  });

  it('لقطة تالفة ⇒ لا شيء بدل الانهيار', () => {
    expect(displayEntitlements({ nope: true })).toEqual([]);
  });
});

describe('counterGrants', () => {
  it('العدّادات الموجبة وحدها تصير رصيداً', () => {
    expect(counterGrants(base.entitlements)).toEqual([
      { key: 'mentor.sessions.total', quantity: 2 },
      { key: 'project.resubmission_cycles', quantity: 1 },
    ]);
  });

  it('لقطة تالفة ترمي — لا منح صامت ناقص', () => {
    expect(() => counterGrants([{ key: 'mentor.sessions.total', value: -1 }])).toThrow();
  });
});

describe('seatState', () => {
  it.each([
    [null, 50, 'UNLIMITED'],
    [10, 9, 'OPEN'],
    [10, 10, 'FULL'],
    [0, 0, 'FULL'],
  ] as const)('سعة %s ومشغول %s ⇒ %s', (capacity, used, state) => {
    expect(seatState(capacity, used)).toBe(state);
  });
});

describe('settlementAction', () => {
  it.each([
    ['PENDING_PAYMENT', null, 'ACTIVATE'],
    ['PENDING_MATCH', null, 'ALREADY'],
    ['ACTIVE', null, 'ALREADY'],
    ['CANCELLED', null, 'REVIVE'],
    ['CANCELLED', 'PENDING_PAYMENT', 'REVIVE'],
    ['CANCELLED', 'PENDING_MATCH', 'CONFLICT'],
    ['CANCELLED', 'ACTIVE', 'CONFLICT'],
  ] as const)('%s مع %s ⇒ %s', (status, other, action) => {
    expect(settlementAction(status, other)).toBe(action);
  });
});
