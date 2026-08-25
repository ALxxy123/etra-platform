import { describe, expect, it } from 'vitest'
import { slideManifest } from './slides'

describe('Day 01 slide manifest', () => {
  it('contains exactly 28 slides in numeric order', () => {
    expect(slideManifest).toHaveLength(28)
    expect(slideManifest.map((slide) => slide.number)).toEqual(
      Array.from({ length: 28 }, (_, index) => index + 1),
    )
  })

  it('provides a unique component key and audience-facing title for every slide', () => {
    expect(new Set(slideManifest.map((slide) => slide.key)).size).toBe(28)
    expect(slideManifest.every((slide) => slide.title.trim().length > 0)).toBe(true)
  })

  it('keeps Day labels out of global slide chrome', () => {
    const chrome = slideManifest.map((slide) => slide.chromeLabel).join(' ')
    expect(chrome).not.toMatch(/DAY|اليوم|Slide|الشريحة/i)
    expect(slideManifest.every((slide) => /^\d{2}$/.test(slide.chromeLabel))).toBe(true)
  })
})
