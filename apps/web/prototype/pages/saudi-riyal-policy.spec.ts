import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (name: string) =>
  readFileSync(new URL(name, import.meta.url), 'utf8')
const priceSurfaces = [
  '../components/CourseCard/CourseCard.tsx',
  './storePublicPages.tsx',
  './publicScreens.tsx',
  './bootcampScreens.tsx',
  './adminScreens.tsx',
  './adminBootcamps.tsx',
  './adminCoupons.tsx',
  './mentorScreens.tsx',
  './ambassadorScreens.tsx',
]

describe('Saudi Riyal visual policy', () => {
  it('keeps course cards numeric until render time', () => {
    const card = read('../components/CourseCard/CourseCard.tsx')
    expect(card).toContain('priceSar: number')
    expect(card).toContain('<SaudiRiyalAmount amount={priceSar}')
    expect(card).not.toContain('price: string')
  })

  it('imports the official amount component on every monetary surface', () => {
    for (const path of priceSurfaces)
      expect(read(path)).toContain('SaudiRiyalAmount')
  })

  it('does not use a visual SAR currency formatter or legacy abbreviation', () => {
    for (const path of priceSurfaces) {
      const source = read(path)
      expect(source).not.toContain("currency: 'SAR'")
      expect(source).not.toMatch(/>[^<{]*(?:ر\.س|ريال)[^<{]*</)
    }
  })
})
