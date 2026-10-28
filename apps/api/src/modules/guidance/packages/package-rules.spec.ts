import { describe, expect, it } from 'vitest';
import {
  effectivePackagePrice,
  guidancePackageVersionContentSchema,
  type GuidancePackageVersionContent,
} from '@etra/validators';
import {
  counterGrants,
  displayEntitlements,
  publishIssues,
  packageSaleAvailable,
  seatState,
  settlementAction,
} from './package-rules';

const base: GuidancePackageVersionContent = {
  price: 349,
  domainPrices: [],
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
    'labs.concurrent_sessions',
    'mentor.switch_requests',
    'career.mock_interview',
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

  it('مساحة اللاب متاحة دون بيع حوسبة وهمية، والوصول الإضافي يحتاجها', () => {
    expect(publishIssues({ ...base, entitlements: [...base.entitlements,
      { key: 'labs.workspace_access', value: 1 }, { key: 'labs.post_access_days', value: 30 },
    ] })).toEqual([]);
    expect(publishIssues({ ...base, entitlements: [...base.entitlements,
      { key: 'labs.post_access_days', value: 30 },
    ] }).join(' ')).toContain('يحتاج تفعيل مساحة اللابات');
  });

  it('عرض Ultimate الكامل لا يُنشر قبل خدماته ولا يُباع من نسخة قديمة', () => {
    expect(publishIssues(base, 'ULTIMATE').join(' ')).toContain('Ultimate');
    expect(packageSaleAvailable('ULTIMATE', base.entitlements)).toBe(false);
    expect(packageSaleAvailable('BASIC', base.entitlements)).toBe(true);
    expect(packageSaleAvailable('PRO', [...base.entitlements, { key: 'career.mock_interview', value: 1 }])).toBe(false);
    expect(packageSaleAvailable('PRO', [{ key: 'unknown', value: 1 }])).toBe(false);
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

describe('السعر حسب المجال', () => {
  const domainPrices = [{ family: 'DATA_ANALYTICS' as const, price: 449 }];

  it('المجال بسعر خاص يأخذه، وغيره يأخذ الأساسي', () => {
    expect(effectivePackagePrice(349, domainPrices, 'DATA_ANALYTICS')).toBe(449);
    expect(effectivePackagePrice(349, domainPrices, 'PROGRAMMING')).toBe(349);
    expect(effectivePackagePrice(349, null, 'AI')).toBe(349);
  });

  it('المجال المكرّر والسعر دون ريال مرفوضان، وغياب الأسعار يعني قائمة فارغة', () => {
    const dup = guidancePackageVersionContentSchema.safeParse({
      ...base,
      domainPrices: [...domainPrices, { family: 'DATA_ANALYTICS', price: 500 }],
    });
    expect(dup.success).toBe(false);
    const cheap = guidancePackageVersionContentSchema.safeParse({ ...base, domainPrices: [{ family: 'AI', price: 0.5 }] });
    expect(cheap.success).toBe(false);
    const { domainPrices: _omit, ...withoutDomains } = base;
    expect(guidancePackageVersionContentSchema.parse(withoutDomains).domainPrices).toEqual([]);
  });
});
