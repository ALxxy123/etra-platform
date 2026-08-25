import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('presentation route client boundary', () => {
  it('keeps component functions inside the client presentation entry', () => {
    const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8')

    expect(source).toContain('PresentationEntry')
    expect(source).not.toContain('day01Slides')
  })

  it('declares the existing site icon so the route has no favicon 404', () => {
    const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8')

    expect(source).toContain("icons: '/favicon.svg'")
  })
})
