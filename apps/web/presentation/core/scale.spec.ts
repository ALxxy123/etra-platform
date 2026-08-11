import { describe, expect, it } from 'vitest'
import { calculatePresentationScale } from './scale'

describe('presentation scale', () => {
  it('fits the fixed 1920 by 1080 canvas inside a widescreen viewport', () => {
    expect(calculatePresentationScale(1920, 1080, 0)).toBe(1)
    expect(calculatePresentationScale(1366, 768, 0)).toBeCloseTo(768 / 1080, 4)
  })

  it('uses the limiting viewport dimension and reserves outer padding', () => {
    expect(calculatePresentationScale(1440, 900, 48)).toBeCloseTo(1344 / 1920, 4)
    expect(calculatePresentationScale(800, 1200, 40)).toBeCloseTo(720 / 1920, 4)
  })

  it('never returns a negative scale for tiny viewports', () => {
    expect(calculatePresentationScale(20, 20, 40)).toBe(0)
  })
})
