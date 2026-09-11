import { describe, expect, it } from 'vitest'
import {
  LIFECYCLE_STATUS,
  accessSummary,
  daysLabel,
  lifecycleStatusLabel,
  preferenceTitle,
} from './lifecycleUi'

const NOW = new Date('2026-11-01T09:00:00.000Z')

describe('عرض مدة الوصول', () => {
  it('يعرض تاريخ الانتهاء بتوقيت الرياض للتسجيل الساري', () => {
    expect(accessSummary({ expiresAt: '2026-11-30T20:59:59.999Z' }, NOW)).toEqual({
      kind: 'active',
      label: 'ينتهي الوصول في ٣٠ نوفمبر ٢٠٢٦',
      daysLeft: 30,
    })
  })

  it('ينبّه في آخر أسبوعين بعدد الأيام', () => {
    expect(accessSummary({ expiresAt: '2026-11-08T09:00:00.000Z' }, NOW)).toMatchObject({
      kind: 'ending',
      label: 'ينتهي الوصول في ٨ نوفمبر ٢٠٢٦ — بقي ٧ أيام',
      daysLeft: 7,
    })
  })

  it('لا ينسب تاريخ انتهاء لتسجيل قديم', () => {
    expect(accessSummary({ expiresAt: null }, NOW)).toMatchObject({ kind: 'legacy', daysLeft: null })
  })

  it('يبقي المعسكر المنتهي ظاهراً بتاريخه — ولو تأخّر العلم من الخادم', () => {
    expect(accessSummary({ expiresAt: '2026-10-30T20:59:59.999Z', accessExpired: true }, NOW)).toMatchObject({
      kind: 'expired',
      label: 'انتهى الوصول في ٣٠ أكتوبر ٢٠٢٦',
    })
    // الخادم قال «سارٍ» لكن الساعة مرّت: الواجهة لا تعد بوصول انتهى.
    expect(accessSummary({ expiresAt: '2026-10-31T09:00:00.000Z', accessExpired: false }, NOW).kind).toBe('expired')
  })

  it('صيغ الأيام العربية', () => {
    expect(daysLabel(1)).toBe('بقي يوم واحد')
    expect(daysLabel(2)).toBe('بقي يومان')
    expect(daysLabel(5)).toBe('بقي ٥ أيام')
    expect(daysLabel(12)).toBe('بقي ١٢ يوماً')
  })
})

describe('حالات رسائل الرحلة', () => {
  it('لا يصف قبول المزوّد بأنه تسليم', () => {
    expect(lifecycleStatusLabel('ACCEPTED')).toBe('قبِلها المزوّد')
    expect(LIFECYCLE_STATUS.ACCEPTED.hint).toContain('لا يعني')
    expect(Object.values(LIFECYCLE_STATUS).map((s) => s.label)).not.toContain('تم التسليم')
  })

  it('الملتبسة تطلب مراجعة لا إعادة', () => {
    expect(LIFECYCLE_STATUS.UNCERTAIN.hint).toContain('قبل أي إعادة')
  })

  it('يعرض الحالة غير المعروفة كما هي بدل إخفائها', () => {
    expect(lifecycleStatusLabel('NEW_STATE')).toBe('NEW_STATE')
  })

  it('عناوين فئات التفضيلات', () => {
    expect(preferenceTitle('news')).toBe('إعلانات المنصة بالبريد')
    expect(preferenceTitle('unknown')).toBe('هذه الرسائل')
  })
})
