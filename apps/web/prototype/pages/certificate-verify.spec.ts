import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * صفحة التحقّق العامة — الوجه الذي تراه جهة التوظيف.
 */
describe('certificate verify page', () => {
  const page = readFileSync(
    resolve(import.meta.dirname, 'certificateVerify.tsx'),
    'utf8',
  )
  const routes = readFileSync(
    resolve(import.meta.dirname, '../AppRoutes.tsx'),
    'utf8',
  )

  it('is routed publicly at the address the certificate prints', () => {
    expect(routes).toContain('path="verify/:code"')
  })

  it('never asks a verifier to sign in', () => {
    // رمز التحقّق نفسه هو المفتاح؛ وطلب حساب يعني ألّا يتحقّق أحد أبداً.
    expect(page).toContain('auth: false')
  })

  it('separates an invalid code from a platform outage', () => {
    /*
     * صاحب العمل يحتاج أن يعرف أن الشهادة **غير صحيحة**، لا أن الموقع
     * متعطّل — والخلط بينهما يتّهم موظّفاً بريئاً أو يبرّئ مزوّراً.
     */
    expect(page).toContain('errorStatus !== 404')
    expect(page).toContain('شهادة غير صالحة')
    expect(page).toContain('تعذّر التحقّق')
  })

  it('keeps the certificate number comparable to the printed document', () => {
    // يُقارن بالعين حرفاً بحرف، فلا يُحوَّل لأرقام عربية هندية.
    expect(page).toContain('cert-verify__number')
    expect(page).not.toContain('formatArNumber(data.certificateNumber')
  })
})
