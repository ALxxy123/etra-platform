import { describe, expect, it } from 'vitest'
import {
  entitlementEditorRows,
  entitlementLine,
  entitlementPayload,
  enrollmentStatusNote,
  paymentOutcome,
  weeksLabel,
} from './guidancePlans'

describe('weeksLabel', () => {
  it.each([
    [1, 'أسبوع واحد'],
    [2, 'أسبوعان'],
    [4, '٤ أسابيع'],
    [8, '٨ أسابيع'],
    [12, '١٢ أسبوعاً'],
  ])('%d ⇒ %s', (weeks, label) => {
    expect(weeksLabel(weeks)).toBe(label)
  })
})

describe('entitlementLine', () => {
  it('العدّاد والحدّ والميزة', () => {
    expect(entitlementLine({ key: 'mentor.sessions.total', label: 'جلسات إرشاد مباشرة', kind: 'counter', value: 4, unit: 'جلسة' })).toBe(
      'جلسات إرشاد مباشرة: ٤',
    )
    expect(entitlementLine({ key: 'mentor.session_minutes', label: 'مدة الجلسة', kind: 'limit', value: 30, unit: 'دقيقة' })).toBe(
      'مدة الجلسة: ٣٠ دقيقة',
    )
    expect(entitlementLine({ key: 'project.defense', label: 'جلسة دفاع عن المشروع النهائي', kind: 'flag', value: 1, unit: null })).toBe(
      'جلسة دفاع عن المشروع النهائي',
    )
  })
})

describe('محرّر الاستحقاقات', () => {
  it('كل المفاتيح تظهر، وغير المفعّل معلَّم لا مخفي', () => {
    const rows = entitlementEditorRows([{ key: 'mentor.sessions.total', value: 2 }])
    expect(rows.find((r) => r.key === 'mentor.sessions.total')).toMatchObject({ value: 2, available: true })
    expect(rows.find((r) => r.key === 'labs.credit_limit')).toMatchObject({ value: 0, available: false })
  })

  it('يُرسل الموجب وحده', () => {
    const rows = entitlementEditorRows([
      { key: 'mentor.sessions.total', value: 2 },
      { key: 'project.defense', value: 0 },
    ])
    expect(entitlementPayload(rows)).toEqual([{ key: 'mentor.sessions.total', value: 2 }])
  })
})

describe('حالة الاشتراك', () => {
  it('«بانتظار التعيين» لا تَعِد بموعد بدء', () => {
    const note = enrollmentStatusNote({ status: 'PENDING_MATCH', cancelReason: null })
    expect(note).toContain('لا تبدأ مدة باقتك قبل اعتماد خطتك')
  })

  it('الإلغاء بالاسترداد يُذكر صراحة', () => {
    expect(enrollmentStatusNote({ status: 'CANCELLED', cancelReason: 'refunded' })).toContain('استُرد')
  })
})

describe('paymentOutcome', () => {
  it.each([
    ['PAID', 'paid'],
    ['FAILED', 'failed'],
    ['REFUNDED', 'failed'],
    ['PENDING', 'waiting'],
    [null, 'waiting'],
  ] as const)('%s ⇒ %s', (status, outcome) => {
    expect(paymentOutcome(status)).toBe(outcome)
  })
})
