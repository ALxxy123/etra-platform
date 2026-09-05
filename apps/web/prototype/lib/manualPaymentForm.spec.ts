import { describe, expect, it } from 'vitest'
import { validateManualPayment, type ManualPaymentForm } from './manualPaymentForm'

const BASE: ManualPaymentForm = {
  studentId: '11111111-1111-4111-8111-111111111111',
  courseId: '22222222-2222-4222-8222-222222222222',
  amount: '330',
  reference: 'TRF-2026-0001',
  transferredAt: '2026-09-01',
  note: '',
}

/** يوم واحد في المستقبل، بصيغة حقل التاريخ. */
const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)

describe('validateManualPayment', () => {
  it('يقبل مدخلاً صحيحاً ويحوّل المبلغ إلى رقم', () => {
    const result = validateManualPayment(BASE)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.amount).toBe(330)
      expect(result.value.reference).toBe('TRF-2026-0001')
    }
  })

  it('يقصّ المسافات من رقم المرجع', () => {
    const result = validateManualPayment({ ...BASE, reference: '  TRF-9  ' })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.reference).toBe('TRF-9')
  })

  it('يحذف الملاحظة الفارغة بدل إرسالها نصّاً فارغاً', () => {
    const result = validateManualPayment({ ...BASE, note: '   ' })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.note).toBeUndefined()
  })

  it('⛔ يرفض مبلغاً غير موجب', () => {
    for (const amount of ['0', '-5']) {
      const result = validateManualPayment({ ...BASE, amount })
      expect(result.ok, `قُبل المبلغ ${amount}`).toBe(false)
      if (!result.ok) expect(result.errors.amount).toBeTruthy()
    }
  })

  it('⛔ يرفض مبلغاً ليس رقماً', () => {
    const result = validateManualPayment({ ...BASE, amount: 'مئة' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.amount).toBeTruthy()
  })

  it('⛔ يرفض رقم مرجع قصيراً أو فارغاً', () => {
    for (const reference of ['', '   ', 'ab']) {
      const result = validateManualPayment({ ...BASE, reference })
      expect(result.ok, `قُبل المرجع «${reference}»`).toBe(false)
      if (!result.ok) expect(result.errors.reference).toBeTruthy()
    }
  })

  it('⛔ يرفض تاريخ تحويل في المستقبل', () => {
    const result = validateManualPayment({ ...BASE, transferredAt: tomorrow })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.transferredAt).toBeTruthy()
  })

  it('⛔ يرفض تاريخاً فارغاً أو غير صالح', () => {
    for (const transferredAt of ['', 'أمس']) {
      const result = validateManualPayment({ ...BASE, transferredAt })
      expect(result.ok, `قُبل التاريخ «${transferredAt}»`).toBe(false)
    }
  })

  it('⛔ يرفض معرّفات غير UUID', () => {
    const result = validateManualPayment({ ...BASE, studentId: 'ahmed' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.studentId).toBeTruthy()
  })

  it('يجمع كل الأخطاء دفعةً واحدة لا واحداً واحداً', () => {
    // نموذجٌ يكشف خطأً واحداً في كل محاولة يجعل الأدمن يرسل خمس مرّات.
    const result = validateManualPayment({
      studentId: 'x',
      courseId: 'y',
      amount: '0',
      reference: '',
      transferredAt: '',
      note: '',
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(Object.keys(result.errors).length).toBeGreaterThan(3)
  })
})
