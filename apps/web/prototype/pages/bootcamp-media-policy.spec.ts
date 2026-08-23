import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const screenFile = resolve(import.meta.dirname, 'bootcampScreens.tsx')
const publicDir = resolve(import.meta.dirname, '../../public')
const approvedMedia = [
  '/editorial/etra-code-fallback.webp',
  '/editorial/etra-data-fallback.webp',
] as const

describe('public bootcamp no-human media policy', () => {
  it('does not consume backend thumbnails for list or detail imagery', () => {
    const source = readFileSync(screenFile, 'utf8')

    expect(source).not.toContain('course.thumbnailUrl')
    expect(source).not.toContain('thumbnailUrl')
  })

  it('references only approved local still-life assets that exist', () => {
    const source = readFileSync(screenFile, 'utf8')
    const referencedMedia = Array.from(
      source.matchAll(/['"](\/editorial\/etra-[^'"]+\.webp)['"]/g),
      (match) => match[1],
    )

    expect(new Set(referencedMedia)).toEqual(new Set(approvedMedia))
    for (const mediaPath of approvedMedia) {
      expect(existsSync(resolve(publicDir, mediaPath.slice(1)))).toBe(true)
    }
  })
})
