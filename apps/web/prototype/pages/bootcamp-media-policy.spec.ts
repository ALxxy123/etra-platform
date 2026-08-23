import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const screenFile = resolve(import.meta.dirname, 'bootcampScreens.tsx')
const programmeFile = resolve(
  import.meta.dirname,
  'editorial/BootcampProgramme.tsx',
)
const publicDir = resolve(import.meta.dirname, '../../public')
const approvedMedia = [
  '/editorial/etra-code-fallback.webp',
  '/editorial/etra-data-fallback.webp',
  '/editorial/etra-product-fallback.webp',
  '/editorial/etra-mobile-fallback.webp',
  '/editorial/etra-security-fallback.webp',
  '/editorial/etra-interface-fallback.webp',
] as const

describe('public bootcamp no-human media policy', () => {
  it('does not consume backend thumbnails for list or detail imagery', () => {
    const source = readFileSync(screenFile, 'utf8')

    expect(source).not.toContain('course.thumbnailUrl')
    expect(source).not.toContain('thumbnailUrl')
  })

  it('references only approved local still-life assets that exist', () => {
    const source = [screenFile, programmeFile]
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n')
    const referencedMedia = Array.from(
      source.matchAll(/['"](\/editorial\/etra-[^'"]+\.webp)['"]/g),
      (match) => match[1],
    )

    expect(new Set(referencedMedia)).toEqual(new Set(approvedMedia))
    for (const mediaPath of approvedMedia) {
      expect(existsSync(resolve(publicDir, mediaPath.slice(1)))).toBe(true)
    }
  })

  it('keeps the enrollment decision beside the programme introduction', () => {
    const source = readFileSync(screenFile, 'utf8')
    const headerStart = source.indexOf('<header className="bootcamp-detail__header">')
    const headerEnd = source.indexOf('</header>', headerStart)
    const decision = source.indexOf('<aside className="bootcamp-detail__side">')
    const cover = source.indexOf('className="bootcamp-detail__cover"')

    expect(headerStart).toBeGreaterThan(-1)
    expect(decision).toBeGreaterThan(headerStart)
    expect(decision).toBeLessThan(headerEnd)
    expect(decision).toBeLessThan(cover)
  })

  it('gives an odd final catalogue item an intentional full-width treatment', () => {
    const css = readFileSync(resolve(import.meta.dirname, 'bootcamps.css'), 'utf8')
    expect(css).toContain('.bootcamps-listing:last-child:nth-child(odd)')
    expect(css).toContain('grid-column: 1 / -1')
  })
})
