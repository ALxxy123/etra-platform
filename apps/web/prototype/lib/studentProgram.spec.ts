import { describe, expect, it } from 'vitest'
import {
  NO_PROGRAM,
  programIsLive,
  verificationPeriodLabel,
} from './studentProgram'

describe('programIsLive', () => {
  /*
   * إشهار «لك خصم ٠٪» أسوأ من الصمت: يعد المستخدم بما لا يناله. والصفر هو
   * الحالة الافتراضية حين يفشل الجلب أو يوقف الأدمن الخصم.
   */
  it('لا يُشهر برنامجاً بلا خصم', () => {
    expect(programIsLive(NO_PROGRAM)).toBe(false)
    expect(programIsLive({ ...NO_PROGRAM, discountPct: 0 })).toBe(false)
  })

  it('يُشهر خصماً حقيقياً', () => {
    expect(programIsLive({ ...NO_PROGRAM, discountPct: 20 })).toBe(true)
    expect(programIsLive({ ...NO_PROGRAM, discountPct: 100 })).toBe(true)
  })

  /* نسبة خارج المدى لا تأتي من إعداد صحيح — تُعامل إيقافاً لا خصماً غريباً. */
  it('يرفض النسب المستحيلة بدل عرضها', () => {
    expect(programIsLive({ ...NO_PROGRAM, discountPct: -5 })).toBe(false)
    expect(programIsLive({ ...NO_PROGRAM, discountPct: 250 })).toBe(false)
  })
})

describe('verificationPeriodLabel', () => {
  /* «١٢ شهراً» صحيحة لكن «سنة» أوضح، و«٢ أشهر» خطأ نحوي صريح. */
  it('يصوغ المدة عربياً سليماً', () => {
    expect(verificationPeriodLabel(12)).toBe('سنة')
    expect(verificationPeriodLabel(24)).toBe('سنتين')
    expect(verificationPeriodLabel(36)).toBe('3 سنوات')
    expect(verificationPeriodLabel(1)).toBe('شهر')
    expect(verificationPeriodLabel(2)).toBe('شهرين')
    expect(verificationPeriodLabel(6)).toBe('6 أشهر')
    expect(verificationPeriodLabel(18)).toBe('18 شهراً')
  })

  it('يصمت حين لا مدة', () => {
    expect(verificationPeriodLabel(0)).toBe('')
  })
})
