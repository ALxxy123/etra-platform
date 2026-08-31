import { describe, expect, it } from 'vitest'
import {
  badgeInitials,
  formatAwardedAt,
  groupByCategory,
  lockedBadges,
  rarityLabel,
  rarityTone,
  type ApiBadge,
  type ApiUserBadge,
} from './badgesData'

function badge(overrides: Partial<ApiBadge> = {}): ApiBadge {
  return {
    id: 'b1',
    name: 'مستكشف الدورات',
    slug: 'course-explorer',
    rarity: 'COMMON',
    ...overrides,
  }
}

function award(overrides: Partial<ApiUserBadge> = {}): ApiUserBadge {
  return {
    id: 'ub1',
    badgeId: 'b1',
    awardedAt: '2026-08-31T10:00:00.000Z',
    badge: badge(),
    ...overrides,
  }
}

describe('rarityTone / rarityLabel', () => {
  it('يعطي كل ندرة درجتها ولونها', () => {
    expect(rarityTone('LEGENDARY')).toBe('warning')
    expect(rarityLabel('FOUNDERS')).toBe('المؤسِّسون')
  })

  it('ندرة مجهولة تُعرض رمادية بدل الانهيار', () => {
    // «ما لا يعرفه الخادم لا يُعرض» لا تعني «ما لا تعرفه الواجهة يكسرها»:
    // ندرة أُضيفت في الخادم يجب أن تظهر لا أن تُفرغ الشاشة.
    expect(rarityTone('MYTHIC')).toBe('gray')
    expect(rarityLabel('MYTHIC')).toBe('MYTHIC')
  })
})

describe('formatAwardedAt', () => {
  it('يصوغ التاريخ بالعربية', () => {
    const text = formatAwardedAt('2026-08-31T10:00:00.000Z')
    expect(text.length).toBeGreaterThan(0)
    // أرقام عربية-هندية كبقيّة المنصة
    expect(/[٠-٩]/.test(text)).toBe(true)
  })

  it('تاريخ غير صالح يُرجع فراغاً لا «Invalid Date»', () => {
    expect(formatAwardedAt('ليس تاريخاً')).toBe('')
    expect(formatAwardedAt('')).toBe('')
  })
})

describe('groupByCategory', () => {
  it('يجمع أوسمة التصنيف الواحد', () => {
    const groups = groupByCategory([
      award({ id: 'a', badge: badge({ category: 'التعلّم' }) }),
      award({ id: 'b', badge: badge({ category: 'الشراء' }) }),
      award({ id: 'c', badge: badge({ category: 'التعلّم' }) }),
    ])
    expect(groups).toHaveLength(2)
    expect(groups.find((g) => g.category === 'التعلّم')?.awards).toHaveLength(2)
  })

  it('الوسام بلا تصنيف يظهر تحت «أوسمة عامة» ولا يُخفى', () => {
    // إخفاؤه يعني أن المستخدم نال وساماً ولا يراه — بسبب حقل إداري ناقص.
    const groups = groupByCategory([award({ badge: badge({ category: null }) })])
    expect(groups).toHaveLength(1)
    expect(groups[0]!.category).toBe('أوسمة عامة')
  })

  it('التصنيف الفارغ يُعامل كغائب', () => {
    const groups = groupByCategory([award({ badge: badge({ category: '   ' }) })])
    expect(groups[0]!.category).toBe('أوسمة عامة')
  })

  it('قائمة فارغة تُنتج مجموعات فارغة', () => {
    expect(groupByCategory([])).toEqual([])
  })
})

describe('badgeInitials', () => {
  it('يأخذ أول حرف من أول كلمتين', () => {
    expect(badgeInitials('مستكشف الدورات')).toBe('ما')
  })

  it('حتمي: نفس الاسم يعطي نفس الحروف دائماً', () => {
    // العشوائية كانت ستجعل الوسام الواحد يبدو مختلفاً في كل تحميل.
    const first = badgeInitials('وسام المثابرة')
    expect(badgeInitials('وسام المثابرة')).toBe(first)
  })

  it('كلمة واحدة تعطي أول حرفين منها', () => {
    expect(badgeInitials('المؤسِّس')).toHaveLength(2)
  })

  it('اسم فارغ لا يكسر العرض', () => {
    expect(badgeInitials('   ')).toBe('؟')
  })
})

describe('lockedBadges', () => {
  it('يُرجع ما لم يُنَل بعد', () => {
    const catalogue = [badge({ id: 'b1' }), badge({ id: 'b2' }), badge({ id: 'b3' })]
    const owned = [award({ badgeId: 'b2' })]
    expect(lockedBadges(catalogue, owned).map((b) => b.id)).toEqual(['b1', 'b3'])
  })

  it('من نال كل شيء لا يبقى له مقفل', () => {
    const catalogue = [badge({ id: 'b1' })]
    expect(lockedBadges(catalogue, [award({ badgeId: 'b1' })])).toEqual([])
  })

  it('كتالوج فارغ لا يكسر الحساب', () => {
    expect(lockedBadges([], [award()])).toEqual([])
  })
})
