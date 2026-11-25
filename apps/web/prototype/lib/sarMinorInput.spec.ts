import { describe, expect, it } from 'vitest'
import { minorToSarInput, sarInputToMinor } from './sarMinorInput'

describe('إدخال حدّ مالي بالريال وحفظه بالهللة', () => {
  it.each([
    ['101', 10_100],
    ['101.5', 10_150],
    ['101.50', 10_150],
    ['  150 ', 15_000],
    ['١٠١', 10_100],
    ['1', 100],
  ])('«%s» ⇒ %s هللة', (raw, minor) => {
    expect(sarInputToMinor(raw)).toBe(minor)
  })

  it.each(['', 'abc', '101.555', '-5', '0.99', '1e3', '10,100', '101.', '.5'])('«%s» مرفوض ولا يُقرَّب بصمت', (raw) => {
    expect(sarInputToMinor(raw)).toBeNull()
  })

  it('العرض: الهللات المخزّنة تظهر ريالاً', () => {
    expect(minorToSarInput(10_100)).toBe('101')
    expect(minorToSarInput(10_150)).toBe('101.50')
    expect(minorToSarInput('10100')).toBe('')
  })

  it('ذهاباً وإياباً بلا فقد', () => {
    for (const minor of [100, 10_099, 10_100, 10_101, 99_999_999]) {
      expect(sarInputToMinor(minorToSarInput(minor))).toBe(minor)
    }
  })
})
