import { describe, expect, it } from 'vitest'
import { costText, hoursText, minFollowUpDay, oldestReviewText, ownerName, seatsText, slaRateText, splitFlags } from './guidanceRisk'

describe('تنبيهات التعثّر', () => {
  it('مالك الإجراء المرشد المعيَّن، والمشرف إن لم يُعيَّن', () => {
    expect(ownerName({ mentor: { fullName: 'سارة' } })).toBe('سارة')
    expect(ownerName({ mentor: null })).toBe('المشرف')
  })

  it('أول يوم للمتابعة الغد بتوقيت الرياض', () => {
    expect(minFollowUpDay(new Date('2026-10-20T10:00:00.000Z'))).toBe('2026-10-21')
    // ١١ مساءً بتوقيت غرينتش = ٢ صباحاً من اليوم التالي في الرياض.
    expect(minFollowUpDay(new Date('2026-10-20T23:00:00.000Z'))).toBe('2026-10-22')
  })

  it('المفتوح والمغلق بترتيب الخادم', () => {
    const flags = [{ id: 'a', status: 'OPEN' as const }, { id: 'b', status: 'RESOLVED' as const }, { id: 'c', status: 'OPEN' as const }]
    expect(splitFlags(flags)).toEqual({ open: [flags[0], flags[2]], resolved: [flags[1]] })
  })
})

describe('لوحة الإدارة', () => {
  it('المقاعد بحدّها أو بلا حدّ', () => {
    expect(seatsText({ capacity: 5, used: 3 })).toBe('٣ من ٥')
    expect(seatsText({ capacity: null, used: 3 })).toBe('٣ — بلا حدّ')
  })

  it('الالتزام بالمهلة غير مقاس بلا إجابات', () => {
    expect(slaRateText({ answered: 0, withinSlaPercent: null })).toBe('غير مقاس — لا إجابات في المدة')
    expect(slaRateText({ answered: 12, withinSlaPercent: 92 })).toBe('٩٢٪ من ١٢ سؤالاً أُجيب')
  })

  it('التكلفة تقدير بأساسه، أو أنّ الأساس غير محدّد', () => {
    expect(costText({ sessionHourRate: null, sessions: null })).toContain('غير محدّدة')
    expect(costText({ sessionHourRate: 120, sessions: 360 })).toBe('٣٦٠ ريال تقديراً (١٢٠ ريال لساعة الجلسة). لا يشمل وقت المراجعة والردود.')
  })

  it('ساعات الجلسات وأقدم مراجعة', () => {
    expect(hoursText(90)).toBe('١٫٥ ساعة')
    expect(hoursText(0)).toBe('٠ ساعة')
    expect(oldestReviewText(null)).toBe('لا تسليم ينتظر')
    expect(oldestReviewText(0)).toBe('أقدمها منذ أقل من ساعة')
    expect(oldestReviewText(30)).toBe('أقدمها منذ ٣٠ ساعة')
    expect(oldestReviewText(49)).toBe('أقدمها منذ يومين')
    expect(oldestReviewText(72)).toBe('أقدمها منذ ٣ أيام')
    expect(oldestReviewText(24 * 12)).toBe('أقدمها منذ ١٢ يوماً')
  })
})
