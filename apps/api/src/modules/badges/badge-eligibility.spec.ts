import { describe, expect, it } from 'vitest';
import {
  eligibleBadgeIds,
  groupByBadge,
  isEligible,
  requiredMetrics,
  type EvaluableRule,
} from './badge-eligibility';

function rule(overrides: Partial<EvaluableRule> = {}): EvaluableRule {
  return {
    badgeId: 'badge-1',
    conditionType: 'COMPLETED_COURSES_COUNT',
    operator: 'GTE',
    conditionValue: '5',
    ...overrides,
  };
}

describe('groupByBadge', () => {
  it('يجمع قواعد الوسام الواحد معاً', () => {
    const grouped = groupByBadge([
      rule({ badgeId: 'a' }),
      rule({ badgeId: 'b' }),
      rule({ badgeId: 'a', conditionType: 'CERTIFICATES_COUNT' }),
    ]);
    expect(grouped.size).toBe(2);
    expect(grouped.get('a')).toHaveLength(2);
    expect(grouped.get('b')).toHaveLength(1);
  });

  it('قائمة فارغة تُنتج خريطة فارغة', () => {
    expect(groupByBadge([]).size).toBe(0);
  });
});

describe('requiredMetrics', () => {
  it('يُرجع الأنواع المتمايزة بلا تكرار — وهذا ما يمنع N+1', () => {
    // مئة وسام تشترط نفس المقياس يجب أن تُنتج استعلاماً واحداً لا مئة.
    const rules = Array.from({ length: 100 }, (_, i) =>
      rule({ badgeId: `badge-${i}` }),
    );
    expect(requiredMetrics(rules)).toEqual(['COMPLETED_COURSES_COUNT']);
  });

  it('يُرجع كل نوع مطلوب مرّة واحدة', () => {
    const metrics = requiredMetrics([
      rule({ conditionType: 'COMPLETED_COURSES_COUNT' }),
      rule({ conditionType: 'CERTIFICATES_COUNT' }),
      rule({ conditionType: 'COMPLETED_COURSES_COUNT' }),
    ]);
    expect(metrics).toHaveLength(2);
    expect(new Set(metrics)).toEqual(
      new Set(['COMPLETED_COURSES_COUNT', 'CERTIFICATES_COUNT']),
    );
  });
});

describe('isEligible', () => {
  it('شرط واحد متحقّق يمنح', () => {
    expect(isEligible([rule()], { COMPLETED_COURSES_COUNT: 5 })).toBe(true);
  });

  it('شرط واحد غير متحقّق يمنع', () => {
    expect(isEligible([rule()], { COMPLETED_COURSES_COUNT: 4 })).toBe(false);
  });

  it('الشروط المتعدّدة (و) لا (أو) — واحد يسقط فيسقط الوسام', () => {
    const rules = [
      rule({ conditionType: 'COMPLETED_COURSES_COUNT', conditionValue: '5' }),
      rule({ conditionType: 'CERTIFICATES_COUNT', conditionValue: '2' }),
    ];
    expect(
      isEligible(rules, { COMPLETED_COURSES_COUNT: 5, CERTIFICATES_COUNT: 2 }),
    ).toBe(true);
    expect(
      isEligible(rules, { COMPLETED_COURSES_COUNT: 5, CERTIFICATES_COUNT: 1 }),
    ).toBe(false);
  });

  it('وسام بلا قواعد لا يُمنح — وإلا مُنح للجميع عند أي حدث', () => {
    // `every` على مصفوفة فارغة تُرجع true منطقياً، وهو هنا خطأ إعداد لا نيّة.
    expect(isEligible([], { COMPLETED_COURSES_COUNT: 99 })).toBe(false);
  });

  it('مقياس غائب (فشل حسابه) يُسقط الاستحقاق ولا يُفترض صفراً', () => {
    // الصفر قيمة صالحة قد تمرّ شرطاً مثل `LTE 0` — فافتراضه عند الفشل كان
    // سيمنح أوساماً بسبب عطب في قاعدة البيانات.
    expect(isEligible([rule({ operator: 'LTE', conditionValue: '0' })], {})).toBe(
      false,
    );
  });

  it('يقيّم المقاييس النصّية مع العددية في وسام واحد', () => {
    const rules = [
      rule({ conditionType: 'EVENT_COURSE_KIND', operator: 'EQ', conditionValue: 'BOOTCAMP' }),
      rule({ conditionType: 'COMPLETED_BOOTCAMPS_COUNT', conditionValue: '1' }),
    ];
    expect(
      isEligible(rules, {
        EVENT_COURSE_KIND: 'BOOTCAMP',
        COMPLETED_BOOTCAMPS_COUNT: 1,
      }),
    ).toBe(true);
    expect(
      isEligible(rules, {
        EVENT_COURSE_KIND: 'COURSE',
        COMPLETED_BOOTCAMPS_COUNT: 1,
      }),
    ).toBe(false);
  });
});

describe('eligibleBadgeIds', () => {
  it('يُرجع المستحقّة وحدها من بين المرشّحة', () => {
    const grouped = groupByBadge([
      rule({ badgeId: 'yes', conditionValue: '5' }),
      rule({ badgeId: 'no', conditionValue: '50' }),
    ]);
    expect(eligibleBadgeIds(grouped, { COMPLETED_COURSES_COUNT: 5 })).toEqual([
      'yes',
    ]);
  });

  it('لا مستحقّ يُنتج قائمة فارغة', () => {
    const grouped = groupByBadge([rule({ conditionValue: '999' })]);
    expect(eligibleBadgeIds(grouped, { COMPLETED_COURSES_COUNT: 1 })).toEqual([]);
  });
});
