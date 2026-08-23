import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../../../..')

describe('ETRA public editorial foundation', () => {
  it('loads all five local Thmanyah weights', () => {
    const layout = readFileSync(resolve(root, 'apps/web/app/layout.tsx'), 'utf8')
    for (const weight of ['300', '400', '500', '700', '800']) {
      expect(layout).toContain(`weight: '${weight}'`)
    }
    expect(layout).toContain("variable: '--font-ui-loaded'")
  })

  it('uses official logo files instead of reconstructed SVG text', () => {
    const logo = readFileSync(
      resolve(root, 'apps/web/prototype/components/Logo/Logo.tsx'),
      'utf8',
    )
    expect(logo).toContain("'/etralogo.png'")
    expect(logo).toContain("'/logo-ETRA-alt.png'")
    expect(logo).not.toContain('<text')
  })

  it('defines the approved paper, ink, violet, radius, and rule tokens', () => {
    const css = readFileSync(
      resolve(root, 'apps/web/prototype/theme/public-editorial.css'),
      'utf8',
    )
    expect(css).toContain('--etra-public-paper: #f6f3ed')
    expect(css).toContain('--etra-public-ink: #111016')
    expect(css).toContain('--etra-public-violet: #5234b7')
    expect(css).toContain('--etra-public-radius: 8px')
    expect(css).toContain('--etra-public-rule: rgba(17, 16, 22, 0.22)')
  })
})
